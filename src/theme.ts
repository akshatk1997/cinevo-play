import { Platform, TextStyle, ViewStyle } from 'react-native';

/** Cinevo palette — modern slate carbon & electric cyan: crisp glass rims, high-contrast typography, zero glow blur. */
export const C = {
  bg: '#07090F',
  bg2: '#0D111A',
  bg3: '#151B28',
  panel: 'rgba(19,25,38,0.88)',
  panelStrong: 'rgba(255,255,255,0.10)',
  border: 'rgba(148,163,184,0.14)',
  borderStrong: 'rgba(148,163,184,0.28)',
  text: '#F4F7FC',
  sub: '#B9C3D8',
  faint: '#7E8AA4',
  amber: '#22D3EE',
  amberLight: '#67E8F9',
  amberDeep: '#0EA5E9',
  violet: '#818CF8',
  sky: '#38BDF8',
  green: '#34D399',
  red: '#FB7185',
};

export const R = { s: 12, m: 18, l: 24, xl: 28, pill: 999 } as const;

/** Crisp surface gradients (zero distracting glow blur). */
export const GRAD = {
  gold: [C.amberLight, C.amber, C.amberDeep] as const,
  card: ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0.02)'] as const,
  hero: ['#111E35', '#0D1322', '#07090F'] as const,
  lounge: ['#0F172A', '#0B101C', '#07090F'] as const,
};

export const shadow = (a = 0.45): ViewStyle =>
  (Platform.select({
    ios: {
      shadowColor: '#000',
      shadowOpacity: a,
      shadowRadius: 28,
      shadowOffset: { width: 0, height: 14 },
    },
    android: { elevation: 12 },
    default: { boxShadow: `0 16px 40px rgba(0,0,0,${a})` } as ViewStyle,
  }) as ViewStyle);

/** Warm glow shadow for gold accents (buttons, play). */
export const glowShadow = (_color = C.amber): ViewStyle => ({});

export const AVATAR_COLORS = [
  '#FFD37A', '#FF8A3D', '#F472B6', '#A78BFA',
  '#38BDF8', '#4ADE9C', '#FF6B81', '#FACC15',
];

export const font = (w: TextStyle['fontWeight']): TextStyle => ({
  fontWeight: w,
  letterSpacing: 0.2,
});

export const T: Record<string, TextStyle> = {
  hero: { fontSize: 34, lineHeight: 42, color: C.text, ...font('800') },
  h1: { fontSize: 26, lineHeight: 33, color: C.text, ...font('800') },
  h2: { fontSize: 19, lineHeight: 25, color: C.text, ...font('700') },
  h3: { fontSize: 15.5, lineHeight: 21, color: C.text, ...font('700') },
  body: { fontSize: 14.5, lineHeight: 21, color: C.sub, ...font('400') },
  small: { fontSize: 12.5, lineHeight: 17.5, color: C.faint, ...font('500') },
  tiny: { fontSize: 11, lineHeight: 15, color: C.faint, ...font('600') },
};

export const GLOW = [
  C.amber,
  C.amberDeep,
] as const;
