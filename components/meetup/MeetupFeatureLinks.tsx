import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
// Sở thích meetup có section riêng (MeetupPreferenceSection) nên không lặp nút ở đây
import { Camera, Clapperboard, MapPinned, MessageCircle, Vote, type LucideIcon } from 'lucide-react-native';
import { Button, Card } from '@/components/common';
import { routes } from '@/constants/routes';
import { useSinglePress } from '@/hooks/useSinglePress';
import { useTheme } from '@/hooks/useTheme';
import { fontSize, fontWeight, spacing } from '@/theme';
import type { MeetupPlaceSelectionMode, MeetupStatus } from '@/types/meetup';
import type { Href } from 'expo-router';

export function MeetupFeatureLinks({
  meetupId,
  meetupStatus,
  placeSelectionMode = 'RECOMMENDATION',
}: {
  meetupId: string;
  meetupStatus?: MeetupStatus;
  placeSelectionMode?: MeetupPlaceSelectionMode;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const handleNavigate = useSinglePress((href: Href) => router.push(href), 500);
  const isDirect = placeSelectionMode === 'DIRECT';
  const canOpenMoments =
    !meetupStatus || meetupStatus === 'selected' || meetupStatus === 'finished';

  const links: { label: string; icon: LucideIcon; href: Href }[] = [
    ...(!isDirect
      ? [
          { label: t('fe2.recommendation.screen_title'), icon: MapPinned, href: routes.meetupRecommendations(meetupId) },
          { label: t('screens.meetup_vote'), icon: Vote, href: routes.meetupVote(meetupId) },
        ]
      : []),
    { label: t('fe2.chat.screen_title'), icon: MessageCircle, href: routes.meetupChat(meetupId) },
    ...(canOpenMoments
      ? [
          { label: t('screens.meetup_moments'), icon: Camera, href: routes.meetupMoments(meetupId) },
          { label: t('screens.meetup_moments_media'), icon: Clapperboard, href: routes.meetupMomentsMedia(meetupId) },
        ]
      : []),
  ];

  return (
    <Card style={styles.card}>
      <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
        {t('meetup.detail.activities_title')}
      </Text>
      <View style={styles.links}>
        {links.map((link) => (
          <Button
            key={link.label}
            label={link.label}
            icon={link.icon}
            variant="secondary"
            fullWidth
            onPress={() => handleNavigate(link.href)}
          />
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.bold },
  links: { gap: spacing.sm },
});
