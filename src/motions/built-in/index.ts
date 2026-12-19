import type {ComponentType} from 'react';
import AnimatedCounter, * as AnimatedCounterMod from './AnimatedCounter/index.tsx';
import ChannelSubscribeBell, * as ChannelSubscribeBellMod from './ChannelSubscribeBell/index.tsx';
import CommentAnimation, * as CommentAnimationMod from './CommentAnimation/index.tsx';
import FollowAnimation, * as FollowAnimationMod from './FollowAnimation/index.tsx';
import LikeAnimation, * as LikeAnimationMod from './LikeAnimation/index.tsx';
import LogoReveal, * as LogoRevealMod from './LogoReveal/index.tsx';
import LowerThird, * as LowerThirdMod from './LowerThird/index.tsx';
import NotificationBell, * as NotificationBellMod from './NotificationBell/index.tsx';
import ProgressBar, * as ProgressBarMod from './ProgressBar/index.tsx';
import SubscribeButton, * as SubscribeButtonMod from './SubscribeButton/index.tsx';
import TextReveal, * as TextRevealMod from './TextReveal/index.tsx';
import {BUILT_IN_MOTION_CONFIGS} from './configs';

const configByFolder = new Map(
  BUILT_IN_MOTION_CONFIGS.map((entry) => [entry.folder, entry.config]),
);

const animatedCounterConfig = configByFolder.get('AnimatedCounter');
const channelSubscribeBellConfig = configByFolder.get('ChannelSubscribeBell');
const commentAnimationConfig = configByFolder.get('CommentAnimation');
const followAnimationConfig = configByFolder.get('FollowAnimation');
const likeAnimationConfig = configByFolder.get('LikeAnimation');
const logoRevealConfig = configByFolder.get('LogoReveal');
const lowerThirdConfig = configByFolder.get('LowerThird');
const notificationBellConfig = configByFolder.get('NotificationBell');
const progressBarConfig = configByFolder.get('ProgressBar');
const subscribeButtonConfig = configByFolder.get('SubscribeButton');
const textRevealConfig = configByFolder.get('TextReveal');

export interface BuiltInMotionEntry {
  folder: string;
  config: unknown;
  component: ComponentType<Record<string, unknown>>;
  moduleExports: Record<string, unknown>;
}

export const BUILT_IN_MOTION_ENTRIES: ReadonlyArray<BuiltInMotionEntry> = [
  {
    folder: 'AnimatedCounter',
    config: animatedCounterConfig,
    component: AnimatedCounter as ComponentType<Record<string, unknown>>,
    moduleExports: AnimatedCounterMod,
  },
  {
    folder: 'ChannelSubscribeBell',
    config: channelSubscribeBellConfig,
    component: ChannelSubscribeBell as ComponentType<Record<string, unknown>>,
    moduleExports: ChannelSubscribeBellMod,
  },
  {
    folder: 'CommentAnimation',
    config: commentAnimationConfig,
    component: CommentAnimation as ComponentType<Record<string, unknown>>,
    moduleExports: CommentAnimationMod,
  },
  {
    folder: 'FollowAnimation',
    config: followAnimationConfig,
    component: FollowAnimation as ComponentType<Record<string, unknown>>,
    moduleExports: FollowAnimationMod,
  },
  {
    folder: 'LikeAnimation',
    config: likeAnimationConfig,
    component: LikeAnimation as ComponentType<Record<string, unknown>>,
    moduleExports: LikeAnimationMod,
  },
  {
    folder: 'LogoReveal',
    config: logoRevealConfig,
    component: LogoReveal as ComponentType<Record<string, unknown>>,
    moduleExports: LogoRevealMod,
  },
  {
    folder: 'LowerThird',
    config: lowerThirdConfig,
    component: LowerThird as ComponentType<Record<string, unknown>>,
    moduleExports: LowerThirdMod,
  },
  {
    folder: 'NotificationBell',
    config: notificationBellConfig,
    component: NotificationBell as ComponentType<Record<string, unknown>>,
    moduleExports: NotificationBellMod,
  },
  {
    folder: 'ProgressBar',
    config: progressBarConfig,
    component: ProgressBar as ComponentType<Record<string, unknown>>,
    moduleExports: ProgressBarMod,
  },
  {
    folder: 'SubscribeButton',
    config: subscribeButtonConfig,
    component: SubscribeButton as ComponentType<Record<string, unknown>>,
    moduleExports: SubscribeButtonMod,
  },
  {
    folder: 'TextReveal',
    config: textRevealConfig,
    component: TextReveal as ComponentType<Record<string, unknown>>,
    moduleExports: TextRevealMod,
  },
];
