const EMAIL_COLLATION = { locale: 'en', strength: 2 };
const MIN_PASSWORD_LENGTH = 15;
const MAX_PASSWORD_BYTES = 72;

const isValidNewPassword = (password) =>
    typeof password === 'string' &&
    password.trim().length > 0 &&
    Array.from(password).length >= MIN_PASSWORD_LENGTH &&
    Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES;

module.exports = { EMAIL_COLLATION, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES, isValidNewPassword };
