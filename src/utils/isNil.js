// Strict-equality replacement for the loose `value == null` / `value != null` checks.
export const isNil = (value) => value === null || value === undefined;
