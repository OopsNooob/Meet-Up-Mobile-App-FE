import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Clock } from 'lucide-react-native';
import { Button } from '@/components/common';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, spacing } from '@/theme';
import { formatMeetupDate, formatMeetupTime } from '@/utils/meetup';

export interface MeetupDateTimeFieldProps {
  label: string;
  value: Date;
  onChange: (value: Date) => void;
  minimumDate: Date;
  error?: string;
  hint?: string;
  disabled?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTimeInput = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * Lịch Material của Android hiển thị/đánh dấu ngày theo UTC. Giờ hẹn sáng sớm giờ VN (vd 01:00 = 18:00 UTC hôm trước)
 * làm lịch mở lùi 1 ngày (BUG-012) → đưa cho lịch mốc 12:00 UTC cùng ngày/tháng/năm địa phương.
 */
const toPickerCalendarDate = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12));

function combine(datePart: Date, timePart: Date): Date {
  const d = new Date(datePart);
  d.setHours(timePart.getHours(), timePart.getMinutes(), 0, 0);
  return d;
}

export function MeetupDateTimeField({ label, value, onChange, minimumDate, error, hint, disabled }: MeetupDateTimeFieldProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [openPicker, setOpenPicker] = useState<'date' | 'time' | null>(null);
  const locale = i18n.language;

  return (
    <View style={styles.container}>
      <Text style={[styles.label, { color: colors.subtext }]}>{label}</Text>

      {Platform.OS === 'web' ? (
        // Web: @expo/ui DateTimePicker không hỗ trợ → giữ nguyên giao diện nút như Android,
        // phủ ô input ngày/giờ trong suốt của trình duyệt lên trên để bấm là mở lịch/đồng hồ
        <View style={styles.row}>
          <View style={[styles.webSlot, styles.flex]}>
            <Button label={formatMeetupDate(value, locale)} icon={CalendarDays} variant="secondary" disabled={disabled} style={styles.flex} />
            <input
              type="date"
              value={toDateInput(value)}
              min={toDateInput(minimumDate)}
              disabled={disabled}
              aria-label={label}
              data-testid="meetup-date-input"
              onClick={openNativePicker}
              onChange={(e) => {
                const [y, m, d] = e.target.value.split('-').map(Number);
                if (!y || !m || !d) return;
                const next = new Date(value);
                next.setFullYear(y, m - 1, d);
                onChange(next);
              }}
              style={webOverlayStyle(disabled)}
            />
          </View>
          <View style={styles.webSlot}>
            <Button label={formatMeetupTime(value, locale)} icon={Clock} variant="secondary" disabled={disabled} />
            <input
              type="time"
              value={toTimeInput(value)}
              disabled={disabled}
              aria-label={label}
              data-testid="meetup-time-input"
              onClick={openNativePicker}
              onChange={(e) => {
                const [h, min] = e.target.value.split(':').map(Number);
                if (Number.isNaN(h) || Number.isNaN(min)) return;
                const next = new Date(value);
                next.setHours(h, min, 0, 0);
                onChange(next);
              }}
              style={webOverlayStyle(disabled)}
            />
          </View>
        </View>
      ) : Platform.OS === 'ios' ? (
        <View style={styles.row}>
          <DateTimePicker
            value={value}
            mode="datetime"
            display="compact"
            minimumDate={minimumDate}
            disabled={disabled}
            locale={locale === 'vi' ? 'vi_VN' : 'en_US'}
            accentColor={colors.primary}
            onValueChange={(_event, date) => onChange(date)}
          />
        </View>
      ) : (
        <View style={styles.row}>
          <Button
            label={formatMeetupDate(value, locale)}
            icon={CalendarDays}
            variant="secondary"
            disabled={disabled}
            onPress={() => setOpenPicker('date')}
            style={styles.flex}
            testID="meetup-date-button"
          />
          <Button
            label={formatMeetupTime(value, locale)}
            icon={Clock}
            variant="secondary"
            disabled={disabled}
            onPress={() => setOpenPicker('time')}
            testID="meetup-time-button"
          />
        </View>
      )}

      {Platform.OS === 'android' && openPicker && (
        <DateTimePicker
          key={openPicker}
          value={openPicker === 'date' ? toPickerCalendarDate(value) : value}
          mode={openPicker}
          presentation="dialog"
          is24Hour
          minimumDate={openPicker === 'date' ? toPickerCalendarDate(minimumDate) : undefined}
          accentColor={colors.primary}
          positiveButton={{ label: t('common.confirm') }}
          negativeButton={{ label: t('common.cancel') }}
          onValueChange={(_event, date) => {
            setOpenPicker(null);
            onChange(openPicker === 'date' ? combine(date, value) : combine(value, date));
          }}
          onDismiss={() => setOpenPicker(null)}
        />
      )}

      {error ? (
        <Text style={[styles.helper, { color: colors.danger }]} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text style={[styles.helper, { color: colors.placeholder }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

/** Mở hộp chọn của trình duyệt khi bấm bất kỳ đâu trên ô (Chrome chỉ mở khi bấm đúng biểu tượng) */
function openNativePicker(e: { currentTarget: HTMLInputElement }) {
  try {
    e.currentTarget.showPicker?.();
  } catch {
    // Trình duyệt cũ không có showPicker → vẫn focus vào ô để gõ
  }
}

const webOverlayStyle = (disabled?: boolean) =>
  ({
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    opacity: 0,
    border: 'none',
    padding: 0,
    margin: 0,
    cursor: disabled ? 'not-allowed' : 'pointer',
  }) as const;

const styles = StyleSheet.create({
  container: { gap: spacing.xs, alignSelf: 'stretch' },
  label: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  webSlot: { position: 'relative' },
  helper: { fontSize: fontSize.xs },
});
