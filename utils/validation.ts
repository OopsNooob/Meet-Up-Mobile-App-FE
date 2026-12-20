/**
 * Validate form phía client. Trả về i18n key (nhóm `validation.*`) thay vì chuỗi để màn hình tự dịch:
 *   t(errors.email, { min: PASSWORD_MIN_LENGTH })
 */

export const PASSWORD_MIN_LENGTH = 8;
/** Khớp BE (@Length(8, 128)) — chặn ở form thay vì để BE trả lỗi chung (BUG-001) */
export const PASSWORD_MAX_LENGTH = 128;
export const DISPLAY_NAME_MAX_LENGTH = 100;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

export const hasErrors = (errors: FieldErrors<string>) => Object.values(errors).some(Boolean);

export function validateEmail(email: string): string | undefined {
  const value = email.trim();
  if (!value) return 'validation.email_required';
  if (!EMAIL_PATTERN.test(value)) return 'validation.email_invalid';
}

export function validateLogin(input: { email: string; password: string }): FieldErrors<'email' | 'password'> {
  return {
    email: validateEmail(input.email),
    // Đăng nhập chỉ kiểm tra trống: không áp quy tắc độ dài để không chặn tài khoản cũ nếu chính sách đổi
    password: input.password ? undefined : 'validation.password_required',
  };
}

/** Dùng chung cho Đăng ký (FE-01) và Sửa hồ sơ (FE-02) */
export function validateDisplayName(displayName: string): string | undefined {
  const name = displayName.trim();
  if (!name) return 'validation.display_name_required';
  if (name.length > DISPLAY_NAME_MAX_LENGTH) return 'validation.display_name_too_long';
}

type RegisterField ='displayName' | 'email' | 'password' | 'confirmPassword';

export function validateRegister(input: Record<RegisterField, string>): FieldErrors<RegisterField> {
  return {
    displayName: validateDisplayName(input.displayName),
    email: validateEmail(input.email),
    password: !input.password
      ? 'validation.password_required'
      : input.password.length < PASSWORD_MIN_LENGTH
        ? 'validation.password_too_short'
        : input.password.length > PASSWORD_MAX_LENGTH
          ? 'validation.password_too_long'
          : undefined,
    confirmPassword: !input.confirmPassword
      ? 'validation.confirm_password_required'
      : input.confirmPassword !== input.password
        ? 'validation.confirm_password_mismatch'
        : undefined,
  };
}
export type MeetupFormField =
  | 'title'
  | 'scheduledAt'
  | 'placeType'
  | 'searchRadiusM'
  | 'selectedPlace'
  | 'inviteeIds';

const MEETUP_PLACE_TYPE_PATTERN = /^[a-z][a-z0-9_]{0,99}$/;

export function validateMeetupForm(
  input: {
    title: string;
    scheduledAt: Date;
    placeSelectionMode?: 'RECOMMENDATION' | 'DIRECT';
    selectedPlace?: { placeId?: string } | null;
    placeType: string | null;
    searchRadiusM: number | null;
    inviteeIds: string[];
  },
  options: { minScheduledAt: Date; titleMaxLength: number; minRadiusM?: number; maxRadiusM?: number },
): FieldErrors<MeetupFormField> {
  const title = input.title.trim();
  const minRadiusM = options.minRadiusM ?? 100;
  const maxRadiusM = options.maxRadiusM ?? 50_000;
  const isDirect = input.placeSelectionMode === 'DIRECT';
  const radius = input.searchRadiusM ?? 0;

  return {
    title: !title
      ? 'validation.meetup_title_required'
      : title.length > options.titleMaxLength
        ? 'validation.meetup_title_too_long'
        : undefined,
    scheduledAt: Number.isNaN(input.scheduledAt.getTime())
      ? 'validation.meetup_time_required'
      : input.scheduledAt.getTime() < options.minScheduledAt.getTime()
        ? 'validation.meetup_time_too_soon'
        : undefined,
    selectedPlace: isDirect && !input.selectedPlace?.placeId?.trim()
      ? 'meetup.form.selected_place_required'
      : undefined,
    placeType: isDirect
      ? undefined
      : !input.placeType
        ? 'validation.meetup_place_type_required'
        : !MEETUP_PLACE_TYPE_PATTERN.test(input.placeType)
          ? 'validation.meetup_place_type_invalid'
          : undefined,
    searchRadiusM: isDirect
      ? undefined
      : !Number.isFinite(radius) || radius <= 0
        ? 'validation.meetup_radius_required'
        : !Number.isInteger(radius) ||
            radius < minRadiusM ||
            radius > maxRadiusM
          ? 'validation.meetup_radius_range'
          : undefined,
    inviteeIds: input.inviteeIds.length > 0 ? undefined : 'validation.meetup_invitees_required',
  };
}

/** FE-30 — lỗi tại từng trường của chế độ "Bình chọn giờ rảnh" */
export interface TimePollFieldErrors {
  /** Lỗi theo từng khung giờ (cùng thứ tự với options) */
  options: (string | undefined)[];
  /** Lỗi chung của danh sách (dưới 2 lựa chọn) */
  list?: string;
  deadline?: string;
}

export function validateTimePoll(
  input: { options: Date[]; deadline: Date },
  rules: { minOptionAt: Date; minOptions: number; now?: Date },
): TimePollFieldErrors {
  const now = rules.now ?? new Date();
  const seen = new Map<number, number>();
  input.options.forEach((d, idx) => {
    const key = Math.floor(d.getTime() / 60_000);
    if (!seen.has(key)) seen.set(key, idx);
  });

  const options = input.options.map((d, idx) => {
    if (Number.isNaN(d.getTime())) return 'validation.meetup_time_required';
    if (d.getTime() < rules.minOptionAt.getTime()) return 'validation.time_option_past';
    // Báo trùng ở dòng xuất hiện sau, giữ nguyên dòng đầu tiên
    if (seen.get(Math.floor(d.getTime() / 60_000)) !== idx) return 'validation.time_option_duplicate';
    return undefined;
  });

  // Chỉ so hạn bình chọn với các khung giờ hợp lệ (khung đã qua đã báo lỗi riêng)
  const valid = input.options.filter((d) => !Number.isNaN(d.getTime()) && d.getTime() >= rules.minOptionAt.getTime());
  const earliest = valid.length ? Math.min(...valid.map((d) => d.getTime())) : NaN;

  return {
    options,
    list: input.options.length < rules.minOptions ? 'validation.time_options_min' : undefined,
    deadline: Number.isNaN(input.deadline.getTime())
      ? 'validation.time_poll_deadline_required'
      : input.deadline.getTime() <= now.getTime()
        ? 'validation.time_poll_deadline_past'
        : Number.isFinite(earliest) && input.deadline.getTime() >= earliest
          ? 'validation.time_poll_deadline_after_option'
          : undefined,
  };
}

export const hasTimePollErrors = (errors: TimePollFieldErrors) =>
  !!errors.list || !!errors.deadline || errors.options.some(Boolean);
