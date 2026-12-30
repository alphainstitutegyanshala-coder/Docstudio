import {
  calculateA4Placement,
  getA4PageMetrics,
  type PageMarginPreset,
  type PageOrientation,
} from '../../utils/docMath';
import type { LoadedImageItem } from '../../utils/imageIo';

interface A4PreviewProps {
  image: LoadedImageItem | null;
  pageNumber: number;
  totalPages: number;
  orientation: PageOrientation;
  marginPreset: PageMarginPreset;
}

export function A4Preview({
  image,
  pageNumber,
  totalPages,
  orientation,
  marginPreset,
}: A4PreviewProps) {
  const metrics = getA4PageMetrics(orientation, marginPreset);
  const placement = image
    ? calculateA4Placement(image.width, image.height, orientation, marginPreset)
    : null;

  const isLandscape = orientation === 'landscape';
  const marginPctX = (metrics.margin / metrics.pageWidth) * 100;
  const marginPctY = (metrics.margin / metrics.pageHeight) * 100;

  return (
    <div className="flex flex-col items-center rounded-2xl border border-slate-200/70 bg-gradient-to-b from-slate-100/90 to-slate-200/45 px-4 py-3.5 dark:border-white/[0.06] dark:from-slate-900/80 dark:to-slate-950/70">
      <div
        data-testid="a4-preview-sheet"
        data-orientation={orientation}
        data-margin={marginPreset}
        className={`relative w-full overflow-hidden rounded-[6px] bg-white shadow-[0_10px_28px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/90 transition-all duration-200 dark:bg-white dark:ring-slate-700/40 ${
          isLandscape ? 'max-w-[196px]' : 'max-w-[126px]'
        }`}
        style={{
          aspectRatio: `${metrics.pageWidth} / ${metrics.pageHeight}`,
        }}
      >
        {metrics.margin > 0 ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute border border-dashed border-blue-400/60"
            style={{
              left: `${marginPctX}%`,
              right: `${marginPctX}%`,
              top: `${marginPctY}%`,
              bottom: `${marginPctY}%`,
            }}
          />
        ) : null}

        {image && placement ? (
          <img
            src={image.previewUrl}
            alt={`A4 preview of ${image.name}`}
            className="absolute object-contain"
            style={{
              left: `${(placement.x / metrics.pageWidth) * 100}%`,
              top: `${(placement.y / metrics.pageHeight) * 100}%`,
              width: `${(placement.width / metrics.pageWidth) * 100}%`,
              height: `${(placement.height / metrics.pageHeight) * 100}%`,
            }}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center px-2 text-center">
            <span className="font-mono text-[10px] font-medium text-slate-400 tabular-nums">
              {metrics.pageWidth} × {metrics.pageHeight}
            </span>
            <span className="mt-0.5 text-[10px] text-slate-400">
              {metrics.margin === 0 ? 'No margin' : `${metrics.margin} mm`}
            </span>
          </div>
        )}
      </div>

      <p className="mt-2.5 text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums text-center">
        {image
          ? `Page ${pageNumber} of ${totalPages} · ${metrics.pageWidth} × ${metrics.pageHeight} mm`
          : `A4 ${isLandscape ? 'Landscape' : 'Portrait'} · ${metrics.pageWidth} × ${metrics.pageHeight} mm`}
      </p>
    </div>
  );
}
