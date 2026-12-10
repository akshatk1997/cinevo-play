import { Platform, TextStyle, ViewStyle } from 'react-native';

/** Cinevo palette — midnight cinema: deep obsidian stage, warm marquee gold, cool sky accents. */
export const C = {
  bg: '#050508',
  bg2: '#0B0B12',
  bg3: '#13131E',
  panel: 'rgba(18,18,29,0.76)',
  panelStrong: 'rgba(255,255,255,0.09)',
  border: 'rgba(255,255,255,0.085)',
  borderStrong: 'rgba(255,255,255,0.17)',
  text: '#FAF9F7',
  sub: '#B8B8C8',
  faint: '#86869A',
  amber: '#FFB437',
  amberLight: '#FFD57E',
  amberDeep: '#FF8438',
  violet: '#A78BFA',
  sky: '#38BDF8',
  green: '#4ADE9C',
  red: '#FF6B81',
};

export const R = { s: 12, m: 18, l: 24, xl: 30, pill: 999 } as const;

/** Premium gradients used across surfaces. */
export const GRAD = {
  gold: [C.amberLight, C.amber, C.amberDeep] as const,
  card: ['rgba(255,255,255,0.075)', 'rgba(255,255,255,0.02)'] as const,
  hero: ['#261C0E', '#11111B', '#08080F'] as const,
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
      shadowOpacity: 0.48,
      shadowRadius: 20,
      shadowOffset: { width: 0, height: 8 },
    },
    android: { elevation: 9 },
    default: {},
  }) as ViewStyle);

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
