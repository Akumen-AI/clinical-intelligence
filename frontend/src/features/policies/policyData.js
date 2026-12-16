/** "SOP_Patient_Handoff_and_Shift_Change.md" → "SOP Patient Handoff and Shift Change". */
export const policyTitle = (filename = '') => filename.replace(/\.(md|txt)$/i, '').replace(/[_-]+/g, ' ');

/** Only Markdown or plain-text UTF-8 policy files can be indexed (backend policy_chatbot router). */
export const policyFileProblem = (file) => {
  if (!/\.(md|txt)$/i.test(file?.name || '')) return 'Only .md or .txt files can be added to the library.';
  if (!file.size) return 'The file is empty.';
  return null;
};
