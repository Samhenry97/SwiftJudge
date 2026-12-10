/** Light and dark mode. No cookie means follow the system setting. */
export const THEME_COOKIE = 'theme';
export type Theme = 'light' | 'dark';
export const isTheme = (t: string): t is Theme => t === 'light' || t === 'dark';
