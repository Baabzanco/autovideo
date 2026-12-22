import type {SVGProps} from 'react';

export interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function SvgBase({size = 14, children, ...props}: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function IconPlay(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4.5 3.25L12.5 8L4.5 12.75V3.25Z" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function IconPause(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="4" y="3.25" width="2.75" height="9.5" rx="0.5" fill="currentColor" stroke="none" />
      <rect x="9.25" y="3.25" width="2.75" height="9.5" rx="0.5" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function IconStop(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function IconPrevFrame(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 3.5V12.5" />
      <path d="M12 3.75L6.5 8L12 12.25V3.75Z" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function IconNextFrame(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 3.5V12.5" />
      <path d="M4 3.75L9.5 8L4 12.25V3.75Z" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function IconFilePlus(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9.5 2H4.5C3.95 2 3.5 2.45 3.5 3V13C3.5 13.55 3.95 14 4.5 14H11.5C12.05 14 12.5 13.55 12.5 13V5L9.5 2Z" />
      <path d="M9.5 2V5H12.5" />
      <path d="M8 7.5V11.5M6 9.5H10" />
    </SvgBase>
  );
}

export function IconFolderOpen(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2 4.5C2 3.95 2.45 3.5 3 3.5H6L7.5 5H13C13.55 5 14 5.45 14 6V12C14 12.55 13.55 13 13 13H3C2.45 13 2 12.55 2 12V4.5Z" />
    </SvgBase>
  );
}

export function IconSave(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 2.5H11.5L13.5 4.5V13C13.5 13.28 13.28 13.5 13 13.5H3C2.72 13.5 2.5 13.28 2.5 13V3C2.5 2.72 2.72 2.5 3 2.5Z" />
      <path d="M5 2.5V6H10.5V2.5" />
      <rect x="5" y="9" width="6" height="4.5" />
    </SvgBase>
  );
}

export function IconFilm(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2" y="3" width="12" height="10" rx="1.25" />
      <path d="M5 3V13M11 3V13M2 6H5M2 10H5M11 6H14M11 10H14" />
    </SvgBase>
  );
}

export function IconImage(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2" y="3" width="12" height="10" rx="1.25" />
      <circle cx="5.5" cy="6.5" r="1" />
      <path d="M2.5 11.5L6 8L8.5 10.5L10.5 8.5L13.5 11.5" />
    </SvgBase>
  );
}

export function IconVideo(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="1.75" y="4" width="8.75" height="8" rx="1.25" />
      <path d="M10.5 6.75L14.25 4.75V11.25L10.5 9.25V6.75Z" />
    </SvgBase>
  );
}

export function IconMotion(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 11.5C5 11.5 5.5 4.5 8 4.5C10.5 4.5 11 11.5 13 11.5" />
      <circle cx="8" cy="4.5" r="1.25" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function IconMic(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="6" y="2.25" width="4" height="6.5" rx="2" />
      <path d="M4 7.5C4 9.71 5.79 11.5 8 11.5C10.21 11.5 12 9.71 12 7.5" />
      <path d="M8 11.5V14M5.75 14H10.25" />
    </SvgBase>
  );
}

export function IconMusic(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6.5 11.5V4L13 2.75V10.25" />
      <circle cx="4.75" cy="11.75" r="1.75" />
      <circle cx="11.25" cy="10.5" r="1.75" />
    </SvgBase>
  );
}

export function IconWaveform(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2.5 8V8M5 5.5V10.5M8 3V13M11 5V11M13.5 7V9" />
    </SvgBase>
  );
}

export function IconZoomIn(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L13.5 13.5M7 5V9M5 7H9" />
    </SvgBase>
  );
}

export function IconZoomOut(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L13.5 13.5M5 7H9" />
    </SvgBase>
  );
}

export function IconVolumeMute(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2.5 6.5H4.75L8 3.75V12.25L4.75 9.5H2.5V6.5Z" />
      <path d="M10.75 6.25L13.75 9.25M13.75 6.25L10.75 9.25" />
    </SvgBase>
  );
}

export function IconLock(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1" />
      <path d="M5.5 7V5C5.5 3.62 6.62 2.5 8 2.5C9.38 2.5 10.5 3.62 10.5 5V7" />
    </SvgBase>
  );
}

export function IconChevronDown(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 6L8 10L12 6" />
    </SvgBase>
  );
}

export function IconSliders(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2.5 4.5H13.5M2.5 8H13.5M2.5 11.5H13.5" />
      <circle cx="5.5" cy="4.5" r="1.25" fill="var(--studio-bg-panel)" />
      <circle cx="10.5" cy="8" r="1.25" fill="var(--studio-bg-panel)" />
      <circle cx="6.5" cy="11.5" r="1.25" fill="var(--studio-bg-panel)" />
    </SvgBase>
  );
}

export function IconPanelLeft(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.25" />
      <path d="M6 2.5V13.5" />
    </SvgBase>
  );
}

export function IconPanelRight(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.25" />
      <path d="M10 2.5V13.5" />
    </SvgBase>
  );
}

export function IconX(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 4L12 12M12 4L4 12" />
    </SvgBase>
  );
}

export function IconGrid(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="2.5" y="2.5" width="4.25" height="4.25" rx="0.75" />
      <rect x="9.25" y="2.5" width="4.25" height="4.25" rx="0.75" />
      <rect x="2.5" y="9.25" width="4.25" height="4.25" rx="0.75" />
      <rect x="9.25" y="9.25" width="4.25" height="4.25" rx="0.75" />
    </SvgBase>
  );
}

export function IconList(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M5.5 4H13.5M5.5 8H13.5M5.5 12H13.5" />
      <circle cx="3" cy="4" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="3" cy="8" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="3" cy="12" r="0.75" fill="currentColor" stroke="none" />
    </SvgBase>
  );
}

export function IconSearch(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="7" cy="7" r="4.25" />
      <path d="M10.25 10.25L13.5 13.5" />
    </SvgBase>
  );
}

export function IconTrash(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 4.5H13M6 4.5V3C6 2.72 6.22 2.5 6.5 2.5H9.5C9.78 2.5 10 2.72 10 3V4.5" />
      <path d="M4.25 4.5L4.75 12.75C4.78 13.17 5.13 13.5 5.55 13.5H10.45C10.87 13.5 11.22 13.17 11.25 12.75L11.75 4.5" />
    </SvgBase>
  );
}

export function IconRefresh(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M13 4V7.5H9.5" />
      <path d="M12.5 7.5A4.75 4.75 0 1 0 11.8 10.8" />
    </SvgBase>
  );
}

export function IconAlert(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8 2.25L14 13H2L8 2.25Z" />
      <path d="M8 6.25V9.25M8 11.25V11.35" />
    </SvgBase>
  );
}

export function IconUpload(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8 10.5V2.75M5 5.5L8 2.5L11 5.5" />
      <path d="M2.5 10.5V12.5C2.5 13.05 2.95 13.5 3.5 13.5H12.5C13.05 13.5 13.5 13.05 13.5 12.5V10.5" />
    </SvgBase>
  );
}

export function IconVolume(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2.5 6.5H4.75L8 3.75V12.25L4.75 9.5H2.5V6.5Z" />
      <path d="M10.5 5.75C11.3 6.35 11.75 7.15 11.75 8C11.75 8.85 11.3 9.65 10.5 10.25" />
      <path d="M12.25 4.25C13.45 5.2 14 6.55 14 8C14 9.45 13.45 10.8 12.25 11.75" />
    </SvgBase>
  );
}

export function IconEye(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M1.75 8C3.2 5.25 5.35 4 8 4C10.65 4 12.8 5.25 14.25 8C12.8 10.75 10.65 12 8 12C5.35 12 3.2 10.75 1.75 8Z" />
      <circle cx="8" cy="8" r="1.75" />
    </SvgBase>
  );
}

export function IconEyeOff(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2.5 2.5L13.5 13.5" />
      <path d="M6.35 4.25C6.88 4.08 7.43 4 8 4C10.65 4 12.8 5.25 14.25 8C13.62 9.18 12.82 10.1 11.88 10.75" />
      <path d="M9.6 11.75C9.08 11.91 8.55 12 8 12C5.35 12 3.2 10.75 1.75 8C2.42 6.72 3.31 5.74 4.35 5.05" />
    </SvgBase>
  );
}

export function IconCopy(props: IconProps) {
  return (
    <SvgBase {...props}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
      <path d="M10.5 5.5V3.5C10.5 2.95 10.05 2.5 9.5 2.5H3.5C2.95 2.5 2.5 2.95 2.5 3.5V9.5C2.5 10.05 2.95 10.5 3.5 10.5H5.5" />
    </SvgBase>
  );
}

export function IconMagnet(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4.5 3V8C4.5 9.93 6.07 11.5 8 11.5C9.93 11.5 11.5 9.93 11.5 8V3" />
      <path d="M3.5 3H5.75M10.25 3H12.5M4.5 5.5H5.75M10.25 5.5H11.5" />
    </SvgBase>
  );
}

export function IconFolderPlus(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2 4.5C2 3.95 2.45 3.5 3 3.5H6L7.5 5H13C13.55 5 14 5.45 14 6V12C14 12.55 13.55 13 13 13H3C2.45 13 2 12.55 2 12V4.5Z" />
      <path d="M8 7V11M6 9H10" />
    </SvgBase>
  );
}

export function IconArrowLeft(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M13 8H3M6.5 4.5L3 8L6.5 11.5" />
    </SvgBase>
  );
}

export function IconFileCode(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9.5 2H4.5C3.95 2 3.5 2.45 3.5 3V13C3.5 13.55 3.95 14 4.5 14H11.5C12.05 14 12.5 13.55 12.5 13V5L9.5 2Z" />
      <path d="M9.5 2V5H12.5" />
      <path d="M6.75 8L5.25 9.5L6.75 11M9.25 8L10.75 9.5L9.25 11" />
    </SvgBase>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8 3.25V12.75M3.25 8H12.75" />
    </SvgBase>
  );
}

export function IconShuffle(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2 4.5H5L10.5 11.5H14" />
      <path d="M12.25 9.75L14 11.5L12.25 13.25" />
      <path d="M10.5 4.5H14" />
      <path d="M12.25 2.75L14 4.5L12.25 6.25" />
      <path d="M2 11.5H5L6.75 9.25" />
      <path d="M8.75 6.75L10.5 4.5" />
    </SvgBase>
  );
}

export function IconSun(props: IconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="8" cy="8" r="2.75" />
      <path d="M8 2V3.25M8 12.75V14M2 8H3.25M12.75 8H14M3.76 3.76L4.64 4.64M11.36 11.36L12.24 12.24M12.24 3.76L11.36 4.64M4.64 11.36L3.76 12.24" />
    </SvgBase>
  );
}

export function IconMoon(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12.75 9.95A5.25 5.25 0 1 1 6.05 3.25A4.1 4.1 0 0 0 12.75 9.95Z" />
    </SvgBase>
  );
}

export function IconClose(props: IconProps) {
  return <IconX {...props} />;
}

export function IconDownload(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M8 2.5V10.25M5 7.5L8 10.5L11 7.5" />
      <path d="M2.5 11V12.5C2.5 13.05 2.95 13.5 3.5 13.5H12.5C13.05 13.5 13.5 13.05 13.5 12.5V11" />
    </SvgBase>
  );
}

export function IconMaximize(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M9.5 2.5H13.5V6.5M13.5 2.5L9 7" />
      <path d="M6.5 13.5H2.5V9.5M2.5 13.5L7 9" />
    </SvgBase>
  );
}

export function IconLink(props: IconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6.5 9.5L9.5 6.5" />
      <path d="M5.25 10.75L4 12A2.12 2.12 0 0 1 1 9L2.25 7.75M10.75 5.25L12 4A2.12 2.12 0 0 1 15 7L13.75 8.25" />
    </SvgBase>
  );
}

