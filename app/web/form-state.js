'use strict';
const FormState = {
  async freezeWhile(form, action) {
    const controls = [...form.querySelectorAll('input,select,textarea,button')];
    const previous = controls.map(control => control.disabled);
    const busy = form.ariaBusy;
    form.ariaBusy = 'true';
    controls.forEach(control => { control.disabled = true; });
    try { return await action(); }
    finally {
      controls.forEach((control,index) => { control.disabled = previous[index]; });
      form.ariaBusy = busy;
    }
  }
};
if (typeof module !== 'undefined') module.exports = FormState;
