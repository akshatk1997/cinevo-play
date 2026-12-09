import { Platform, TextStyle, ViewStyle } from 'react-native';

/** Cinevo palette — midnight cinema: deep obsidian stage, warm marquee gold. */
export const C = {
  bg: '#060609',
  bg2: '#0B0B11',
  bg3: '#12121B',
  panel: 'rgba(255,255,255,0.04)',
  panelStrong: 'rgba(255,255,255,0.085)',
  border: 'rgba(255,255,255,0.07)',
  borderStrong: 'rgba(255,255,255,0.15)',
  text: '#FAF9F7',
  sub: '#B6B6C4',
  faint: '#838392',
  amber: '#FFB437',
  amberLight: '#FFD37A',
  amberDeep: '#FF8A3D',
  violet: '#A78BFA',
  green: '#4ADE9C',
  red: '#FF6B81',
};

export const R = { s: 12, m: 18, l: 24, xl: 30, pill: 999 } as const;

/** Premium gradients used across surfaces. */
export const GRAD = {
  gold: [C.amberLight, C.amber, C.amberDeep] as const,
  card: ['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.025)'] as const,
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
    default: {},
  }) as ViewStyle);

/** Warm glow shadow for gold accents (buttons, play). */
export const glowShadow = (color = C.amber): ViewStyle =>
  (Platform.select({
    ios: {
      shadowColor: color,
      shadowOpacity: 0.45,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
    },
    android: { elevation: 8 },
    default: {},
  }) as ViewStyle);

export const AVATAR_COLORS = [
  '#FFD37A', '#FF8A3D', '#F472B6', '#A78BFA',
  '#60A5FA', '#4ADE9C', '#FF6B81', '#FACC15',
];

export const font = (w: TextStyle['fontWeight']): TextStyle => ({
  fontWeight: w,
  letterSpacing: Platform.OS === 'ios' ? 0.2 : 0.2,
});

export const T: Record<string, TextStyle> = {
  hero: { fontSize: 34, lineHeight: 42, color: C.text, ...font('800') },
  h1: { fontSize: 26, lineHeight: 33, color: C.text, ...font('800') },
  h2: { fontSize: 19, lineHeight: 25, color: C.text, ...font('700') },
  h3: { fontSize: 15.5, lineHeight: 21, color: C.text, ...font('700') },
  body: { fontSize: 14.5, lineHeight: 21, color: C.sub, ...font('400') },
  small: { fontSize: 12.5, lineHeight: 17, color: C.faint, ...font('500') },
  tiny: { fontSize: 11, lineHeight: 15, color: C.faint, ...font('600') },
};

export const GLOW = [
  C.amber,
  C.amberDeep,
] as const;
