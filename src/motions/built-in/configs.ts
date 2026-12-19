import animatedCounterConfig from './AnimatedCounter/config.json';
import channelSubscribeBellConfig from './ChannelSubscribeBell/config.json';
import commentAnimationConfig from './CommentAnimation/config.json';
import followAnimationConfig from './FollowAnimation/config.json';
import likeAnimationConfig from './LikeAnimation/config.json';
import logoRevealConfig from './LogoReveal/config.json';
import lowerThirdConfig from './LowerThird/config.json';
import notificationBellConfig from './NotificationBell/config.json';
import progressBarConfig from './ProgressBar/config.json';
import subscribeButtonConfig from './SubscribeButton/config.json';
import textRevealConfig from './TextReveal/config.json';

export interface BuiltInMotionConfigEntry {
  folder: string;
  config: unknown;
}

export const BUILT_IN_MOTION_CONFIGS: ReadonlyArray<BuiltInMotionConfigEntry> = [
  {folder: 'AnimatedCounter', config: animatedCounterConfig},
  {folder: 'ChannelSubscribeBell', config: channelSubscribeBellConfig},
  {folder: 'CommentAnimation', config: commentAnimationConfig},
  {folder: 'FollowAnimation', config: followAnimationConfig},
  {folder: 'LikeAnimation', config: likeAnimationConfig},
  {folder: 'LogoReveal', config: logoRevealConfig},
  {folder: 'LowerThird', config: lowerThirdConfig},
  {folder: 'NotificationBell', config: notificationBellConfig},
  {folder: 'ProgressBar', config: progressBarConfig},
  {folder: 'SubscribeButton', config: subscribeButtonConfig},
  {folder: 'TextReveal', config: textRevealConfig},
];
