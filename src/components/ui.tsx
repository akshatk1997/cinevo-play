import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { C, R, T, shadow, glowShadow } from '../theme';

/* ---------------- Pressable scale wrapper ---------------- */
export function PressScale({
  children,
  onPress,
  disabled,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const onIn = () => s.set(withSpring(0.96, { damping: 18, stiffness: 320 }));
  const onOut = () => s.set(withSpring(1, { damping: 16, stiffness: 280 }));
  return (
    <Animated.View style={[anim, style]}>
      <Pressable onPress={onPress} disabled={disabled} onPressIn={onIn} onPressOut={onOut}>
        {children}
      </Pressable>
    </Animated.View>
  );
}

/* ---------------- Staggered Fade-In Section ---------------- */
export function FadeInSection({
  children,
  delay = 0,
  offset = 10,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  offset?: number;
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(offset);

  useEffect(() => {
    const easing = Easing.out(Easing.cubic);
    const raf = requestAnimationFrame(() => {
      opacity.value = withDelay(delay, withTiming(1, { duration: 220, easing }));
      translateY.value = withDelay(delay, withTiming(0, { duration: 220, easing }));
    });
    // Fallback ensures elements never remain invisible if web RAF is throttled on background tabs
    const fallback = setTimeout(() => {
      if (opacity.value < 1) {
        opacity.value = withTiming(1, { duration: 140, easing });
        translateY.value = withTiming(0, { duration: 140, easing });
      }
    }, delay + 300);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(fallback);
    };
  }, [delay, offset, opacity, translateY]);

  const anim = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[anim, style]}>{children}</Animated.View>;
}

/* ---------------- Animated Pulse Dot ---------------- */
export function PulseDot({ color = C.amber, size = 7 }: { color?: string; size?: number }): React.JSX.Element {
  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(0.35, { duration: 1100, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [pulse]);
  const anim = useAnimatedStyle(() => ({
    opacity: pulse.value,
    transform: [{ scale: 0.9 + pulse.value * 0.2 }],
  }));
  return (
    <Animated.View
      style={[
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        anim,
      ]}
    />
  );
}

/* ---------------- Button ---------------- */
interface BtnProps {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress?: () => void;
  variant?: 'primary' | 'ghost' | 'soft' | 'danger';
  size?: 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}

export function Btn({
  label,
  icon,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled,
  loading,
  style,
}: BtnProps): React.JSX.Element {
  const pad = size === 'lg' ? 18 : 13;
  const bg =
    variant === 'primary'
      ? [C.amberLight, C.amberDeep]
      : variant === 'danger'
      ? ['rgba(255,107,129,0.18)', 'rgba(255,107,129,0.18)']
      : variant === 'soft'
      ? [C.panelStrong, C.panelStrong]
      : ['transparent', 'transparent'];
  const fg = variant === 'primary' ? '#1D1406' : variant === 'ghost' ? C.amber : C.text;
  const border = variant === 'ghost' ? { borderWidth: 1.2, borderColor: C.borderStrong } : null;
  const elevate = variant === 'primary' ? glowShadow() : variant === 'danger' || variant === 'soft' ? shadow(0.35) : null;
  return (
    <PressScale onPress={onPress} disabled={disabled || loading}>
      <View
        style={[
          styles.btn,
          {
            paddingVertical: pad,
            opacity: disabled ? 0.45 : 1,
          },
          border,
          elevate,
          style,
        ]}
      >
        {variant !== 'ghost' && variant !== 'danger' ? (
          <View style={[StyleSheet.absoluteFill, { borderRadius: R.pill, overflow: 'hidden' }]}>
            <LinearBtn colors={bg as [string, string]} />
          </View>
        ) : (
          <View
            style={[
              StyleSheet.absoluteFill,
              { borderRadius: R.pill, backgroundColor: bg[0] },
            ]}
          />
        )}
        {loading ? (
          <ActivityIndicator color={fg} />
        ) : (
          <>
            {icon ? <Ionicons name={icon} size={17} color={fg} style={{ marginRight: 7 }} /> : null}
            <Text style={[styles.btnLabel, { color: fg }]}>{label}</Text>
          </>
        )}
      </View>
    </PressScale>
  );
}

function LinearBtn({ colors }: { colors: [string, string] }): React.JSX.Element {
  return <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />;
}

/* ---------------- IconButton ---------------- */
export function IconButton({
  icon,
  onPress,
  color = C.text,
  size = 21,
  disabled,
  badge,
  style,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress?: () => void;
  color?: string;
  size?: number;
  disabled?: boolean;
  badge?: string | number;
  style?: ViewStyle;
}): React.JSX.Element {
  return (
    <PressScale onPress={onPress} disabled={disabled}>
      <View style={[styles.iconBtn, { opacity: disabled ? 0.4 : 1 }, style]}>
        <Ionicons name={icon} size={size} color={color} />
        {badge !== undefined && badge !== '' ? (
          <View style={styles.iconBadge}>
            <Text style={styles.iconBadgeText}>{badge}</Text>
          </View>
        ) : null}
      </View>
    </PressScale>
  );
}

/* ---------------- Card ---------------- */
export function Card({
  children,
  style,
  padded = true,
  glow,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  glow?: boolean;
}): React.JSX.Element {
  return (
    <View
      style={[
        styles.card,
        padded && { padding: 18 },
        glow && {
          borderColor: 'rgba(255,180,55,0.36)',
          backgroundColor: 'rgba(255,180,55,0.08)',
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/* ---------------- Input ---------------- */
export function Input({
  value,
  onChangeText,
  placeholder,
  icon,
  autoCapitalize = 'none',
  autoCorrect = false,
  keyboardType = 'default',
  maxLength,
  multiline,
  style,
  focused,
  onFocus,
  onBlur,
  textAlign,
  returnKey,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoCorrect?: boolean;
  keyboardType?: 'default' | 'url' | 'number-pad' | 'email-address' | 'ascii-capable';
  maxLength?: number;
  multiline?: boolean;
  style?: StyleProp<ViewStyle>;
  focused?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  textAlign?: 'left' | 'center';
  returnKey?: 'done' | 'go' | 'search' | 'send' | 'next';
}): React.JSX.Element {
  return (
    <View style={[styles.inputWrap, focused && styles.inputWrapFocused, style]}>
      {icon ? <Ionicons name={icon} size={17} color={focused ? C.amber : C.faint} style={{ marginRight: 10 }} /> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={C.faint}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        keyboardType={keyboardType}
        maxLength={maxLength}
        multiline={multiline}
        onFocus={onFocus}
        onBlur={onBlur}
        textAlign={textAlign}
        returnKeyType={returnKey}
        style={[styles.input, textAlign === 'center' && { textAlign: 'center' }]}
      />
    </View>
  );
}

/* ---------------- Chip ---------------- */
export function Chip({
  label,
  icon,
  active,
  onPress,
  color,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  active?: boolean;
  onPress?: () => void;
  color?: string;
}): React.JSX.Element {
  return (
    <PressScale onPress={onPress}>
      <View style={[styles.chip, active && styles.chipActive]}>
        {icon ? (
          <Ionicons name={icon} size={14} color={active ? '#1D1406' : color || C.sub} style={{ marginRight: 6 }} />
        ) : null}
        <Text style={[styles.chipText, active && { color: '#1D1406' }]}>{label}</Text>
      </View>
    </PressScale>
  );
}

/* ---------------- Badge ---------------- */
export function Badge({
  text,
  tone = 'neutral',
  dot,
}: {
  text: string;
  tone?: 'neutral' | 'amber' | 'green' | 'violet' | 'red';
  dot?: boolean;
}): React.JSX.Element {
  const colors: Record<string, string> = {
    neutral: C.sub,
    amber: C.amber,
    green: C.green,
    violet: C.violet,
    red: C.red,
  };
  const c = colors[tone];
  return (
    <View style={[styles.badge, { borderColor: `${c}55`, backgroundColor: `${c}1A` }]}>
      {dot ? <View style={[styles.badgeDot, { backgroundColor: c }]} /> : null}
      <Text style={[styles.badgeText, { color: c }]}>{text}</Text>
    </View>
  );
}

/* ---------------- Avatar ---------------- */
export function Avatar({
  name,
  color,
  size = 34,
  ring,
}: {
  name: string;
  color: string;
  size?: number;
  ring?: boolean;
}): React.JSX.Element {
  const letter = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: `${color}2E`,
          borderColor: ring ? color : 'transparent',
        },
      ]}
    >
      <Text style={[styles.avatarText, { color, fontSize: size * 0.42 }]}>{letter}</Text>
    </View>
  );
}

/* ---------------- Segmented control ---------------- */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string; icon?: keyof typeof Ionicons.glyphMap }[];
  value: T;
  onChange: (v: T) => void;
}): React.JSX.Element {
  return (
    <View style={styles.segmentWrap}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <PressScale key={o.key} onPress={() => onChange(o.key)} style={{ flex: 1 }}>
            <View style={[styles.segment, active && styles.segmentActive]}>
              {o.icon ? (
                <Ionicons name={o.icon} size={15} color={active ? '#1D1406' : C.sub} style={{ marginRight: 6 }} />
              ) : null}
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{o.label}</Text>
            </View>
          </PressScale>
        );
      })}
    </View>
  );
}

/* ---------------- Section title ---------------- */
export function SectionTitle({ title, sub }: { title: string; sub?: string }): React.JSX.Element {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={T.h2}>{title}</Text>
      {sub ? <Text style={[T.small, { marginTop: 3 }]}>{sub}</Text> : null}
    </View>
  );
}

/* ---------------- Empty state ---------------- */
export function EmptyState({
  icon,
  title,
  note,
  action,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  note?: string;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={26} color={C.amber} />
      </View>
      <Text style={[T.h3, { marginTop: 14, textAlign: 'center' }]}>{title}</Text>
      {note ? <Text style={[T.small, { marginTop: 6, textAlign: 'center' }]}>{note}</Text> : null}
      {action ? <View style={{ marginTop: 16 }}>{action}</View> : null}
    </View>
  );
}

/* ---------------- Spinner ---------------- */
export function Spinner({ size = 'large' }: { size?: 'small' | 'large' }): React.JSX.Element {
  return <ActivityIndicator color={C.amber} size={size} />;
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 52,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    paddingHorizontal: 24,
    overflow: 'hidden',
  },
  btnLabel: { fontSize: 15.5, fontWeight: '800', letterSpacing: 0.5 },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 16,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: C.amber,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  iconBadgeText: { fontSize: 10, fontWeight: '800', color: '#1D1406' },
  card: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
    borderRadius: R.xl,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16,16,28,0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
    borderRadius: R.l,
    paddingHorizontal: 16,
    minHeight: 56,
  },
  inputWrapFocused: { borderColor: C.amber, backgroundColor: 'rgba(255,180,55,0.06)' },
  input: { flex: 1, color: C.text, fontSize: 15, fontWeight: '500', paddingVertical: 12 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    height: 38,
    borderRadius: R.pill,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipActive: { backgroundColor: C.amber, borderColor: C.amber },
  chipText: { fontSize: 13.5, fontWeight: '700', color: C.sub },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 8,
    borderWidth: 1,
  },
  badgeDot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  avatarText: { fontWeight: '800' },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: R.pill,
    padding: 4,
  },
  segment: {
    flex: 1,
    height: 38,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  segmentActive: { backgroundColor: C.amber },
  segmentText: { fontSize: 13.5, fontWeight: '700', color: C.sub },
  segmentTextActive: { color: '#1D1406' },
  empty: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: 28 },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: 'rgba(255,180,55,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,55,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
