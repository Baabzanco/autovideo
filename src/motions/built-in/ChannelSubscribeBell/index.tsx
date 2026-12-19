import type {FC} from 'react';
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import bellChimeAudio from './assets/bell-chime.wav';

export interface ChannelSubscribeBellProps {
  channelName?: string;
  channelHandle?: string;
  logoUrl?: string;
  subscribeLabel?: string;
  subscribedLabel?: string;
  cardBgColor?: string;
  subscribeColor?: string;
  bellColor?: string;
  textColor?: string;
  enableSound?: boolean;
  soundVolume?: number;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export const ChannelSubscribeBell: FC<ChannelSubscribeBellProps> = ({
  channelName = 'AutoVideo Studio',
  channelHandle = '@autovideostudio',
  logoUrl = '',
  subscribeLabel = 'Subscribe',
  subscribedLabel = 'Subscribed',
  cardBgColor = '#0f1117',
  subscribeColor = '#ef4444',
  bellColor = '#facc15',
  textColor = '#f8fafc',
  enableSound = true,
  soundVolume = 0.7,
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const safeDuration = Math.max(24, durationInFrames);

  // Proportional timeline milestones (frame-accurate & resize-safe)
  const enterEnd = Math.max(8, Math.round(safeDuration * 0.12));
  const cursorEnterStart = Math.round(safeDuration * 0.12);
  const subClickFrame = Math.max(enterEnd + 4, Math.round(safeDuration * 0.32));
  const bellRevealStart = Math.min(safeDuration - 8, subClickFrame + Math.max(3, Math.round(fps * 0.18)));
  const cursorToBellStart = Math.min(safeDuration - 6, bellRevealStart + Math.max(2, Math.round(fps * 0.14)));
  const bellClickFrame = Math.min(
    safeDuration - 4,
    Math.max(cursorToBellStart + 6, Math.round(safeDuration * 0.62)),
  );
  const cursorExitStart = Math.min(safeDuration - 2, bellClickFrame + Math.max(6, Math.round(fps * 0.3)));
  const cursorExitEnd = Math.min(safeDuration - 1, cursorExitStart + Math.max(6, Math.round(fps * 0.35)));
  const exitStart = Math.max(bellClickFrame + 2, safeDuration - Math.round(fps * 0.45));
  const exitEnd = Math.max(exitStart + 1, safeDuration);

  // Card entrance & exit
  const enterSpring = spring({
    frame,
    fps,
    config: {damping: 15, stiffness: 170},
  });
  const exitProgress = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const cardOpacity = Math.min(
    interpolate(enterSpring, [0, 1], [0, 1]),
    interpolate(exitProgress, [0, 1], [1, 0]),
  );
  const cardTranslateY =
    interpolate(enterSpring, [0, 1], [60 * unit, 0]) +
    interpolate(exitProgress, [0, 1], [0, 42 * unit]);
  const cardScale =
    interpolate(enterSpring, [0, 1], [0.88, 1]) *
    interpolate(exitProgress, [0, 1], [1, 0.94]);

  // Subscribe state & click feedback
  const isSubscribed = frame >= subClickFrame;
  const subClickElapsed = Math.max(0, frame - subClickFrame);
  const subClickSpring = spring({
    frame: subClickElapsed,
    fps,
    config: {damping: 12, stiffness: 280},
  });
  const subPressDown = interpolate(
    frame,
    [subClickFrame - 3, subClickFrame, subClickFrame + 4],
    [1, 0.91, 1],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
  );
  const subRippleOpacity = isSubscribed
    ? interpolate(subClickElapsed, [0, 14], [0.75, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 0;
  const subRippleScale = isSubscribed
    ? interpolate(subClickElapsed, [0, 14], [0.85, 1.55], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 0.85;

  // Bell reveal after subscribe click
  const bellRevealSpring = spring({
    frame: Math.max(0, frame - bellRevealStart),
    fps,
    config: {damping: 13, stiffness: 210},
  });
  const showBell = frame >= bellRevealStart;

  // Bell click & ringing state
  const isBellClicked = frame >= bellClickFrame;
  const bellClickElapsed = Math.max(0, frame - bellClickFrame);
  const bellPressDown = interpolate(
    frame,
    [bellClickFrame - 3, bellClickFrame, bellClickFrame + 4],
    [1, 0.86, 1],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
  );
  const bellSwingDeg = isBellClicked
    ? Math.sin(bellClickElapsed * 0.95) * Math.exp(-bellClickElapsed * 0.13) * 24
    : showBell
      ? Math.sin(Math.max(0, frame - bellRevealStart) * 0.5) *
        Math.exp(-Math.max(0, frame - bellRevealStart) * 0.25) *
        10
      : 0;
  const bellRippleOpacity = isBellClicked
    ? interpolate(bellClickElapsed, [0, 16], [0.85, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 0;
  const bellRippleScale = isBellClicked
    ? interpolate(bellClickElapsed, [0, 16], [0.85, 1.85], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 0.85;
  const soundWaveOpacity = isBellClicked
    ? interpolate(bellClickElapsed, [0, 4, 22], [0, 1, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 0;

  // Layout geometry for exact cursor targeting inside the button row
  const subBtnWidth = 210 * unit;
  const btnHeight = 62 * unit;
  const btnGap = 12 * unit;
  const bellSlotWidth = 62 * unit;

  const subCenterX = subBtnWidth / 2;
  const subCenterY = btnHeight / 2;
  const bellCenterX = subBtnWidth + btnGap + bellSlotWidth / 2;
  const bellCenterY = btnHeight / 2;

  const cursorMoveToSub = interpolate(frame, [cursorEnterStart, subClickFrame - 2], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const cursorMoveToBell = interpolate(frame, [cursorToBellStart, bellClickFrame - 2], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });
  const cursorFadeIn = interpolate(frame, [cursorEnterStart, cursorEnterStart + 6], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const cursorFadeOut = interpolate(frame, [cursorExitStart, cursorExitEnd], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const cursorOpacity = Math.min(cursorFadeIn, cursorFadeOut);

  const cursorX =
    frame < cursorToBellStart
      ? interpolate(cursorMoveToSub, [0, 1], [subCenterX + 120 * unit, subCenterX])
      : interpolate(cursorMoveToBell, [0, 1], [subCenterX, bellCenterX]);

  const cursorY =
    frame < cursorToBellStart
      ? interpolate(cursorMoveToSub, [0, 1], [subCenterY + 120 * unit, subCenterY + 2 * unit])
      : interpolate(cursorMoveToBell, [0, 1], [subCenterY + 2 * unit, bellCenterY + 2 * unit]) +
        interpolate(frame, [cursorExitStart, cursorExitEnd], [0, 48 * unit], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });

  const cursorPressScale = Math.min(
    interpolate(
      frame,
      [subClickFrame - 3, subClickFrame, subClickFrame + 4],
      [1, 0.8, 1],
      {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
    ),
    interpolate(
      frame,
      [bellClickFrame - 3, bellClickFrame, bellClickFrame + 4],
      [1, 0.8, 1],
      {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
    ),
  );

  const trimmedLogo = logoUrl.trim();
  const safeLogoUrl =
    trimmedLogo &&
    (trimmedLogo.startsWith('/') ||
      trimmedLogo.startsWith('http://') ||
      trimmedLogo.startsWith('https://') ||
      trimmedLogo.startsWith('data:image/'))
      ? trimmedLogo
      : '';

  const animatedBellWidth = showBell ? bellRevealSpring * (bellSlotWidth + btnGap) : 0;

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingBottom: `${86 * unit}px`,
        pointerEvents: 'none',
      }}
    >
      {enableSound ? (
        <Sequence from={bellClickFrame}>
          <Audio src={bellChimeAudio} volume={Math.max(0, Math.min(1, soundVolume))} />
        </Sequence>
      ) : null}

      <div
        style={{
          position: 'relative',
          opacity: cardOpacity,
          transform: `translateY(${cardTranslateY}px) scale(${cardScale})`,
          backgroundColor: cardBgColor,
          border: `${1.5 * unit}px solid rgba(255,255,255,0.14)`,
          borderRadius: 24 * unit,
          padding: `${18 * unit}px ${24 * unit}px`,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 20 * unit,
          boxShadow: `0 ${22 * unit}px ${60 * unit}px rgba(0,0,0,0.58)`,
          maxWidth: width * 0.92,
        }}
      >
        {/* Channel Avatar / Logo */}
        <div
          style={{
            width: 74 * unit,
            height: 74 * unit,
            borderRadius: '9999px',
            overflow: 'hidden',
            flexShrink: 0,
            backgroundColor: subscribeColor,
            border: `${2.5 * unit}px solid ${isBellClicked ? bellColor : 'rgba(255,255,255,0.22)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: isBellClicked
              ? `0 0 ${20 * unit}px rgba(250,204,21,0.35)`
              : `0 ${6 * unit}px ${18 * unit}px rgba(0,0,0,0.35)`,
          }}
        >
          {safeLogoUrl ? (
            <Img
              src={safeLogoUrl}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
          ) : (
            <span
              style={{
                color: '#ffffff',
                fontSize: 28 * unit,
                fontWeight: 800,
                letterSpacing: '-0.02em',
              }}
            >
              {getInitials(channelName)}
            </span>
          )}
        </div>

        {/* Channel Name & Address / Handle */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            minWidth: 160 * unit,
            maxWidth: 360 * unit,
            paddingRight: 10 * unit,
          }}
        >
          <span
            style={{
              color: textColor,
              fontSize: 28 * unit,
              fontWeight: 700,
              lineHeight: 1.15,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {channelName || 'Channel Name'}
          </span>
          {channelHandle.trim() ? (
            <span
              style={{
                color: '#94a3b8',
                fontSize: 18 * unit,
                fontWeight: 500,
                marginTop: 4 * unit,
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {channelHandle}
            </span>
          ) : null}
        </div>

        {/* Buttons Row + Synchronized Cursor */}
        <div
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            flexShrink: 0,
          }}
        >
          {/* Subscribe / Subscribed Button */}
          <div
            style={{
              position: 'relative',
              width: subBtnWidth,
              height: btnHeight,
              flexShrink: 0,
              transform: `scale(${subPressDown})`,
            }}
          >
            {/* Click #1 Ripple */}
            {subRippleOpacity > 0.01 ? (
              <div
                style={{
                  position: 'absolute',
                  inset: -4 * unit,
                  borderRadius: 9999,
                  border: `${3 * unit}px solid ${subscribeColor}`,
                  opacity: subRippleOpacity,
                  transform: `scale(${subRippleScale})`,
                }}
              />
            ) : null}

            <div
              style={{
                width: '100%',
                height: '100%',
                borderRadius: 9999,
                backgroundColor: isSubscribed ? '#27272a' : subscribeColor,
                border: `${1.5 * unit}px solid ${isSubscribed ? 'rgba(255,255,255,0.2)' : 'transparent'}`,
                color: isSubscribed ? '#e4e4e7' : '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8 * unit,
                fontSize: 22 * unit,
                fontWeight: 700,
                letterSpacing: '0.01em',
                boxShadow: isSubscribed
                  ? 'none'
                  : `0 ${10 * unit}px ${26 * unit}px rgba(239,68,68,0.35)`,
                whiteSpace: 'nowrap',
              }}
            >
              {isSubscribed ? (
                <svg
                  width={22 * unit}
                  height={22 * unit}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#4ade80"
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{
                    transform: `scale(${interpolate(subClickSpring, [0, 1], [0.5, 1])})`,
                  }}
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : null}
              <span>{isSubscribed ? subscribedLabel : subscribeLabel}</span>
            </div>
          </div>

          {/* Bell Button (expands into view right after Subscribe click) */}
          <div
            style={{
              width: Math.max(0, animatedBellWidth),
              height: btnHeight,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              overflow: 'visible',
              flexShrink: 0,
            }}
          >
            {showBell ? (
              <div
                style={{
                  position: 'relative',
                  width: bellSlotWidth,
                  height: btnHeight,
                  flexShrink: 0,
                  opacity: interpolate(bellRevealSpring, [0, 1], [0, 1]),
                  transform: `scale(${interpolate(bellRevealSpring, [0, 1], [0.35, 1]) * bellPressDown})`,
                }}
              >
                {/* Click #2 Ripple */}
                {bellRippleOpacity > 0.01 ? (
                  <div
                    style={{
                      position: 'absolute',
                      inset: -4 * unit,
                      borderRadius: '9999px',
                      border: `${3 * unit}px solid ${bellColor}`,
                      opacity: bellRippleOpacity,
                      transform: `scale(${bellRippleScale})`,
                    }}
                  />
                ) : null}

                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: '9999px',
                    backgroundColor: isBellClicked ? 'rgba(250,204,21,0.16)' : '#27272a',
                    border: `${2 * unit}px solid ${isBellClicked ? bellColor : 'rgba(255,255,255,0.2)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    style={{
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: `rotate(${bellSwingDeg}deg)`,
                      transformOrigin: 'top center',
                    }}
                  >
                    <svg
                      width={28 * unit}
                      height={28 * unit}
                      viewBox="0 0 24 24"
                      fill={isBellClicked ? bellColor : 'none'}
                      stroke={isBellClicked ? bellColor : '#e4e4e7'}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                    {soundWaveOpacity > 0.01 ? (
                      <>
                        <svg
                          width={12 * unit}
                          height={20 * unit}
                          viewBox="0 0 10 20"
                          fill="none"
                          stroke={bellColor}
                          strokeWidth={2.2}
                          strokeLinecap="round"
                          style={{
                            position: 'absolute',
                            left: -10 * unit,
                            top: 1 * unit,
                            opacity: soundWaveOpacity,
                          }}
                        >
                          <path d="M7 4C4 7 4 13 7 16" />
                        </svg>
                        <svg
                          width={12 * unit}
                          height={20 * unit}
                          viewBox="0 0 10 20"
                          fill="none"
                          stroke={bellColor}
                          strokeWidth={2.2}
                          strokeLinecap="round"
                          style={{
                            position: 'absolute',
                            right: -10 * unit,
                            top: 1 * unit,
                            opacity: soundWaveOpacity,
                          }}
                        >
                          <path d="M3 4C6 7 6 13 3 16" />
                        </svg>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Animated Mouse Pointer Cursor */}
          {cursorOpacity > 0.01 ? (
            <div
              style={{
                position: 'absolute',
                left: cursorX,
                top: cursorY,
                opacity: cursorOpacity,
                transform: `scale(${cursorPressScale})`,
                transformOrigin: 'top left',
                zIndex: 20,
                filter: `drop-shadow(0 ${6 * unit}px ${10 * unit}px rgba(0,0,0,0.55))`,
              }}
            >
              <svg
                width={38 * unit}
                height={38 * unit}
                viewBox="0 0 28 28"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M4 3L22 14.5L13.5 16.5L10.5 25L4 3Z"
                  fill="#ffffff"
                  stroke="#0f172a"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          ) : null}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export default ChannelSubscribeBell;
