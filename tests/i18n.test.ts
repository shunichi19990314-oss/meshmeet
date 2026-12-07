import { describe, expect, it } from 'vitest';
import { DICTIONARIES, t, getLang, setLang } from '../src/i18n';

describe('i18n dictionaries', () => {
  it('have exactly the same keys in English and Japanese', () => {
    const enKeys = Object.keys(DICTIONARIES.en).sort();
    const jaKeys = Object.keys(DICTIONARIES.ja).sort();
    expect(jaKeys).toEqual(enKeys);
  });

  it('have a non-empty string for every key in both languages', () => {
    for (const lang of ['en', 'ja'] as const) {
      for (const [key, value] of Object.entries(DICTIONARIES[lang])) {
        expect(typeof value, `${lang}.${key}`).toBe('string');
        expect(value.trim().length, `${lang}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('keep the same {placeholders} in both languages', () => {
    const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(DICTIONARIES.en) as (keyof typeof DICTIONARIES.en)[]) {
      expect(placeholders(DICTIONARIES.ja[key]), key).toEqual(placeholders(DICTIONARIES.en[key]));
    }
  });
});

describe('t()', () => {
  it('substitutes placeholders', () => {
    setLang('en');
    expect(t('sysJoined', { name: 'Zoe' })).toBe('Zoe joined the call.');
    setLang('ja');
    expect(t('sysJoined', { name: 'Zoe' })).toBe('Zoe さんが参加しました。');
    setLang('en');
  });

  it('leaves unknown placeholders untouched', () => {
    setLang('en');
    expect(t('sysJoined')).toBe('{name} joined the call.');
  });

  it('getLang reflects setLang', () => {
    setLang('ja');
    expect(getLang()).toBe('ja');
    setLang('en');
    expect(getLang()).toBe('en');
  });
});
