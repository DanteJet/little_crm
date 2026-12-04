import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'little-crm-lessons-test-')), 'crm.sqlite');
const { server } = await import('../src/server.js');
const { db } = await import('../src/db.js');

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close() {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

test('lesson datetime-local input is saved as the entered club wall time', async (t) => {
  const port = await listen();
  t.after(close);
  const base = `http://127.0.0.1:${port}`;

  const login = await fetch(`${base}/login`, {
    method: 'POST',
    body: new URLSearchParams({ login: 'admin', password: 'admin123' }),
    redirect: 'manual',
  });
  const cookie = login.headers.get('set-cookie');
  assert.ok(cookie);

  const type = db.prepare('SELECT id FROM membership_types LIMIT 1').get();
  const studentUser = db.prepare('INSERT INTO users (login, password_hash, role) VALUES (?, ?, ?)').run('student-lesson', 'unused', 'student');
  const student = db.prepare('INSERT INTO students (user_id, full_name, birth_date, student_type, membership_type_id) VALUES (?, ?, ?, ?, ?)')
    .run(studentUser.lastInsertRowid, 'Ученик на занятие', '2015-01-01', 'child', type.id);

  const response = await fetch(`${base}/admin/lessons`, {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({
      starts_at: '2026-06-12T22:30',
      duration_minutes: '60',
      student_ids: String(student.lastInsertRowid),
    }),
    redirect: 'manual',
  });
  assert.equal(response.status, 302);

  const lesson = db.prepare('SELECT starts_at FROM lessons ORDER BY id DESC LIMIT 1').get();
  assert.equal(lesson.starts_at, '2026-06-12T19:30:00.000Z');
});

test('adding students to an existing lesson time keeps the group and its guests', async (t) => {
  if (!server.listening) {
    const port = await listen();
    t.after(close);
    var base = `http://127.0.0.1:${port}`;
  } else {
    var base = `http://127.0.0.1:${server.address().port}`;
  }

  const login = await fetch(`${base}/login`, {
    method: 'POST',
    body: new URLSearchParams({ login: 'admin', password: 'admin123' }),
    redirect: 'manual',
  });
  const cookie = login.headers.get('set-cookie');
  assert.ok(cookie);

  const type = db.prepare('SELECT id FROM membership_types LIMIT 1').get();
  const studentUserA = db.prepare('INSERT INTO users (login, password_hash, role) VALUES (?, ?, ?)').run('student-group-a', 'unused', 'student');
  const studentA = db.prepare('INSERT INTO students (user_id, full_name, birth_date, student_type, membership_type_id) VALUES (?, ?, ?, ?, ?)')
    .run(studentUserA.lastInsertRowid, 'Первый ученик', '2015-01-01', 'child', type.id);
  const studentUserB = db.prepare('INSERT INTO users (login, password_hash, role) VALUES (?, ?, ?)').run('student-group-b', 'unused', 'student');
  const studentB = db.prepare('INSERT INTO students (user_id, full_name, birth_date, student_type, membership_type_id) VALUES (?, ?, ?, ?, ?)')
    .run(studentUserB.lastInsertRowid, 'Второй ученик', '2015-01-01', 'child', type.id);

  for (const studentId of [studentA.lastInsertRowid, studentB.lastInsertRowid]) {
    const response = await fetch(`${base}/admin/lessons`, {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams({
        starts_at: '2026-06-16T18:00',
        duration_minutes: '60',
        student_ids: String(studentId),
        participant_count: studentId === studentA.lastInsertRowid ? '2' : '1',
      }),
      redirect: 'manual',
    });
    assert.equal(response.status, 302);
  }

  const lessonCount = db.prepare("SELECT COUNT(*) AS count FROM lessons WHERE starts_at='2026-06-16T15:00:00.000Z'").get().count;
  const linkedCount = db.prepare("SELECT COUNT(*) AS count FROM lesson_students ls JOIN lessons l ON l.id=ls.lesson_id WHERE l.starts_at='2026-06-16T15:00:00.000Z'").get().count;
  assert.equal(lessonCount, 1);
  assert.equal(linkedCount, 2);
  const schedule = await fetch(`${base}/admin?date=2026-06-16`, { headers: { cookie } });
  assert.match(await schedule.text(), /3 чел\./);
});

test('repeat month fills lessons only through the end of the selected month', async (t) => {
  if (!server.listening) {
    const port = await listen();
    t.after(close);
    var base = `http://127.0.0.1:${port}`;
  } else {
    var base = `http://127.0.0.1:${server.address().port}`;
  }

  const login = await fetch(`${base}/login`, {
    method: 'POST',
    body: new URLSearchParams({ login: 'admin', password: 'admin123' }),
    redirect: 'manual',
  });
  const cookie = login.headers.get('set-cookie');
  assert.ok(cookie);

  const type = db.prepare('SELECT id FROM membership_types LIMIT 1').get();
  const studentUser = db.prepare('INSERT INTO users (login, password_hash, role) VALUES (?, ?, ?)').run('student-repeat-month', 'unused', 'student');
  const student = db.prepare('INSERT INTO students (user_id, full_name, birth_date, student_type, membership_type_id) VALUES (?, ?, ?, ?, ?)')
    .run(studentUser.lastInsertRowid, 'Ученик на месяц', '2015-01-01', 'child', type.id);

  const response = await fetch(`${base}/admin/lessons`, {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({
      starts_at: '2026-01-05T18:00',
      duration_minutes: '60',
      student_ids: String(student.lastInsertRowid),
      repeat_month: '1',
    }),
    redirect: 'manual',
  });
  assert.equal(response.status, 302);

  const januaryLessons = db.prepare("SELECT starts_at FROM lessons WHERE starts_at>='2026-01-01T00:00:00.000Z' AND starts_at<'2026-02-01T00:00:00.000Z' ORDER BY starts_at").all();
  assert.deepEqual(januaryLessons.map((lesson) => lesson.starts_at), [
    '2026-01-05T15:00:00.000Z',
    '2026-01-12T15:00:00.000Z',
    '2026-01-19T15:00:00.000Z',
    '2026-01-26T15:00:00.000Z',
  ]);
  const februaryContinuation = db.prepare("SELECT COUNT(*) AS count FROM lessons WHERE starts_at='2026-02-02T15:00:00.000Z'").get();
  assert.equal(februaryContinuation.count, 0);
});

test('individual lessons block overlapping additions and edits, including month repeats', async (t) => {
  const base = `http://127.0.0.1:${await listen()}`;
  t.after(close);
  const login = await fetch(`${base}/login`, {
    method: 'POST',
    body: new URLSearchParams({ login: 'admin', password: 'admin123' }),
    redirect: 'manual',
  });
  const cookie = login.headers.get('set-cookie');
  assert.ok(cookie);

  function postLesson(starts_at, fields = {}, action = '/admin/lessons') {
    return fetch(base + action, {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams({ starts_at, duration_minutes: '60', ...fields }),
      redirect: 'manual',
    });
  }

  assert.equal((await postLesson('2026-07-13T18:00', { is_individual: '1' })).status, 302);
  const individual = db.prepare("SELECT id FROM lessons WHERE starts_at='2026-07-13T15:00:00.000Z' AND is_individual=1").get();
  assert.ok(individual);

  const overlap = await postLesson('2026-07-13T17:30');
  assert.equal(overlap.status, 409);
  assert.match(await overlap.text(), /пересекается с индивидуальным занятием/);
  assert.equal((await postLesson('2026-07-13T18:00')).status, 409);
  assert.equal((await postLesson('2026-07-13T18:30')).status, 409);
  assert.equal((await postLesson('2026-07-13T19:00')).status, 302);
  assert.equal((await postLesson('2026-07-13T19:15', { is_individual: '1' })).status, 409);

  const group = db.prepare("SELECT id FROM lessons WHERE starts_at='2026-07-13T16:00:00.000Z'").get();
  assert.equal((await postLesson('2026-07-13T18:45', {}, `/admin/lessons/${group.id}/edit`)).status, 409);
  assert.equal((await postLesson('2026-07-13T18:00', { duration_minutes: '75' }, `/admin/lessons/${individual.id}/edit`)).status, 409);

  assert.equal((await postLesson('2026-07-06T18:00', { repeat_month: '1' })).status, 409);
  const julyLessons = db.prepare("SELECT id FROM lessons WHERE starts_at LIKE '2026-07-%' ORDER BY starts_at").all();
  assert.deepEqual(julyLessons.map(({ id }) => id), [individual.id, group.id]);

  const deletion = await fetch(`${base}/admin/lessons/${individual.id}/delete`, {
    method: 'POST',
    headers: { cookie },
    redirect: 'manual',
  });
  assert.equal(deletion.status, 302);
  assert.equal((await postLesson('2026-07-13T18:00')).status, 302);
});
