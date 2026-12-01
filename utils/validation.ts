/**
 * Validate form phía client. Trả về i18n key (nhóm `validation.*`) thay vì chuỗi để màn hình tự dịch:
 *   t(errors.email, { min: PASSWORD_MIN_LENGTH })
 */

export const PASSWORD_MIN_LENGTH = 8;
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

/** Giới hạn của BE cho `avatarUrl` (UpdateProfileRequest) */
export const AVATAR_URL_MAX_LENGTH = 1000;

/** Link avatar: rỗng = xóa ảnh (hợp lệ); có nhập thì phải là http(s) URL */
export function validateAvatarUrl(value: string): string | undefined {
  const url = value.trim();
  if (!url) return undefined;
  if (url.length > AVATAR_URL_MAX_LENGTH) return 'validation.avatar_url_too_long';
  if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) return 'validation.avatar_url_invalid';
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
        : undefined,
    confirmPassword: !input.confirmPassword
      ? 'validation.confirm_password_required'
      : input.confirmPassword !== input.password
        ? 'validation.confirm_password_mismatch'
        : undefined,
  };
}
export type MeetupFormField = 'title' | 'scheduledAt' | 'placeType' | 'searchRadiusM' | 'inviteeIds';

export function validateMeetupForm(
  input: { title: string; scheduledAt: Date; placeType: string | null; searchRadiusM: number; inviteeIds: string[] },
  options: { minScheduledAt: Date; titleMaxLength: number },
): FieldErrors<MeetupFormField> {
  const title = input.title.trim();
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
    placeType: input.placeType ? undefined : 'validation.meetup_place_type_required',
    searchRadiusM: input.searchRadiusM > 0 ? undefined : 'validation.meetup_radius_required',
    inviteeIds: input.inviteeIds.length > 0 ? undefined : 'validation.meetup_invitees_required',
  };
}
