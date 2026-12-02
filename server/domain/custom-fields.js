'use strict';

const FIELD_TYPES = ['text', 'number', 'date', 'choice', 'checkbox'];

function normalizeChoices(type, input) {
  if (type !== 'choice') return { choices: [], error: null };
  if (!Array.isArray(input) || input.length === 0 || input.length > 50) {
    return { choices: [], error: 'A choice field needs at least one choice and cannot exceed 50.' };
  }
  const choices = input.map((item) => typeof item === 'string' ? item.trim() : '');
  if (choices.some((item) => !item || item.length > 80)) {
    return { choices: [], error: 'Each choice must contain 1-80 characters.' };
  }
  if (new Set(choices.map((item) => item.toLowerCase())).size !== choices.length) {
    return { choices: [], error: 'Choice names must be unique, ignoring case.' };
  }
  return { choices, error: null };
}

function validateCustomFieldValue(field, value) {
  if (value === null) return { value: null, error: null };
  switch (field.field_type) {
    case 'text':
      if (typeof value === 'string' && value.length <= 2000) return { value, error: null };
      return { error: `${field.name}: enter text of at most 2,000 characters.` };
    case 'number':
      if (typeof value === 'number' && Number.isFinite(value)) return { value, error: null };
      return { error: `${field.name}: enter a valid number.` };
    case 'date':
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
        && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
        && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value) {
        return { value, error: null };
      }
      return { error: `${field.name}: enter a valid date.` };
    case 'choice':
      if (typeof value === 'string' && field.choices.includes(value)) return { value, error: null };
      return { error: `${field.name}: choose one of the available options.` };
    case 'checkbox':
      if (typeof value === 'boolean') return { value, error: null };
      return { error: `${field.name}: choose true or false.` };
    default:
      return { error: `${field.name}: this field type is not supported.` };
  }
}

module.exports = { FIELD_TYPES, normalizeChoices, validateCustomFieldValue };
