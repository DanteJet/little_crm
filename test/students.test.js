import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';

process.env.DB_PATH = ':memory:';
const { server } = await import('../src/server.js');
const { db } = await import('../src/db.js');

test('student deletion requires admin access and removes the account and its linked records', async (t) => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  function post(path, fields, cookie = '') {
    return fetch(base + path, {
      method: 'POST',
      headers: { cookie },
      body: new URLSearchParams(fields),
      redirect: 'manual',
    });
  }
  const admin = await post('/login', { login: 'admin', password: 'admin123' });
  const adminCookie = admin.headers.get('set-cookie');
  assert.ok(adminCookie);

  const credentials = { login: 'student-to-delete', password: 'Temporary123!' };
  const type = db.prepare('SELECT id FROM membership_types WHERE visits=8').get();
  const created = await post('/admin/students', {
    ...credentials,
    full_name: 'Учётная запись для удаления',
    birth_date: '2015-01-01',
    student_type: 'child',
    membership_type_id: String(type.id),
  }, adminCookie);
  assert.equal(created.status, 302);

  const student = db.prepare('SELECT s.id, s.user_id FROM students s JOIN users u ON u.id=s.user_id WHERE u.login=?').get(credentials.login);
  const subscription = db.prepare('SELECT id FROM subscriptions WHERE student_id=?').get(student.id);
  const lessonId = db.prepare("INSERT INTO lessons (starts_at) VALUES ('2026-06-15T15:00:00Z')").run().lastInsertRowid;
  db.prepare('INSERT INTO lesson_students (lesson_id, student_id) VALUES (?, ?)').run(lessonId, student.id);
  db.prepare('INSERT INTO attendance_log (student_id, lesson_id) VALUES (?, ?)').run(student.id, lessonId);
  db.prepare('INSERT INTO payments (student_id, subscription_id, amount) VALUES (?, ?, 1000)').run(student.id, subscription.id);

  const session = await post('/login', credentials);
  const studentCookie = session.headers.get('set-cookie');
  assert.ok(studentCookie);
  const path = `/admin/students/${student.id}/delete`;
  assert.equal((await post(path, {}, studentCookie)).status, 403);
  assert.equal((await fetch(base + path, { headers: { cookie: adminCookie } })).status, 404);

  const deleted = await post(path, {}, adminCookie);
  assert.equal(deleted.status, 302);
  assert.equal(deleted.headers.get('location'), '/admin/students');
  assert.equal((await fetch(`${base}/admin/students/${student.id}`, { headers: { cookie: adminCookie } })).status, 404);
  assert.equal((await post('/login', credentials)).status, 401);
  const staleSession = await fetch(base + '/student', { headers: { cookie: studentCookie }, redirect: 'manual' });
  assert.equal(staleSession.headers.get('location'), '/login');

  assert.equal(db.prepare('SELECT id FROM users WHERE id=?').get(student.user_id), undefined);
  for (const table of ['subscriptions', 'payments', 'attendance_log', 'lesson_students']) {
    assert.equal(db.prepare(`SELECT 1 FROM ${table} WHERE student_id=?`).get(student.id), undefined);
  }
  assert.ok(db.prepare('SELECT id FROM lessons WHERE id=?').get(lessonId));
});
