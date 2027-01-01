import { Platform, TextStyle, ViewStyle } from 'react-native';

/** Cinevo palette — modern midnight theater: deep obsidian stage, crisp glass rims, warm marquee amber. */
export const C = {
  bg: '#05050A',
  bg2: '#0B0B14',
  bg3: '#141524',
  panel: 'rgba(17,18,29,0.86)',
  panelStrong: 'rgba(255,255,255,0.09)',
  border: 'rgba(255,255,255,0.10)',
  borderStrong: 'rgba(255,255,255,0.20)',
  text: '#FAF9F7',
  sub: '#C6C7D9',
  faint: '#8D8FA6',
  amber: '#FFB437',
  amberLight: '#FFE08A',
  amberDeep: '#FF7A2F',
  violet: '#A78BFA',
  sky: '#38BDF8',
  green: '#4ADE9C',
  red: '#FF6B81',
};

export const R = { s: 12, m: 18, l: 24, xl: 28, pill: 999 } as const;

/** Crisp surface gradients (zero distracting glow blur). */
export const GRAD = {
  gold: [C.amberLight, C.amber, C.amberDeep] as const,
  card: ['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.02)'] as const,
  hero: ['#1F1736', '#101224', '#080911'] as const,
  lounge: ['#14182B', '#0B0C16', '#06070D'] as const,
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
