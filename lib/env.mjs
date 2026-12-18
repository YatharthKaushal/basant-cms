// Settings come from the environment (see ../.env.example). Read at call time so tests can change them.
export const env = (name, fallback = '') => (process.env[name] ?? fallback).toString().trim();
export const flag = (name) => ['1', 'true', 'yes', 'on'].includes(env(name).toLowerCase());
