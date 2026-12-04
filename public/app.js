function syncDateTimePicker(picker) {
  const date = picker.querySelector('[data-datetime-date]');
  const time = picker.querySelector('[data-datetime-time]');
  const value = picker.querySelector('[data-datetime-value]');
  if (!date || !time || !value) return;
  value.value = date.value && time.value ? `${date.value}T${time.value}` : '';
}

document.querySelectorAll('[data-datetime-picker]').forEach((picker) => {
  syncDateTimePicker(picker);
  picker.addEventListener('input', () => syncDateTimePicker(picker));
  picker.addEventListener('change', () => syncDateTimePicker(picker));
});

document.querySelectorAll('[data-lesson-form]').forEach((form) => {
  const students = form.elements.student_ids;
  const count = form.elements.participant_count;
  const selectedCount = () => students.selectedOptions.length;
  let extraParticipants = Math.max(0, Number(count.value) - selectedCount());

  function addOptions(start) {
    for (let number = start; number < start + 20 && Number.isSafeInteger(number); number += 1) {
      count.add(new Option(String(number), String(number)));
    }
  }

  function syncParticipantCount() {
    const minimum = selectedCount();
    const total = Math.min(Number.MAX_SAFE_INTEGER, minimum + extraParticipants);
    count.replaceChildren();
    addOptions(minimum);
    if (total >= minimum + 20) addOptions(total);
    count.value = String(total);
  }

  students.addEventListener('change', syncParticipantCount);
  count.addEventListener('change', () => {
    extraParticipants = Number(count.value) - selectedCount();
    if (count.selectedIndex === count.length - 1) addOptions(Number(count.value) + 1);
  });
  syncParticipantCount();
});

document.querySelectorAll('.modal-details').forEach((details) => {
  const backdrop = details.querySelector('.modal-backdrop');
  const close = details.querySelector('.modal-close');
  backdrop?.addEventListener('click', (event) => {
    if (event.target === backdrop) details.open = false;
  });
  close?.addEventListener('click', () => { details.open = false; });
});
