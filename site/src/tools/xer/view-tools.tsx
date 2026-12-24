import { Button } from '../../ui/button';
import { fitProject, setAllCollapsed, zoom, zoomBy } from './store';
import { MAX_PX_PER_DAY, ZOOM_STEP } from './time-scale';

/** Above the table and chart: every band open or closed at once, and the chart's zoom. */
export function ViewTools() {
  const now = zoom.value;
  // The chart zooms between the whole project in view and the widest day; at either end one button rests.
  const canZoomOut = now !== null && now.pxPerDay > now.fit;
  const canZoomIn = now !== null && now.pxPerDay < Math.max(now.fit, MAX_PX_PER_DAY);

  return (
    <div class="toolbar xer-tools">
      <Button size="sm" variant="ghost" icon="unfold" onClick={() => setAllCollapsed(false)}>
        Expand all
      </Button>
      <Button size="sm" variant="ghost" icon="fold" onClick={() => setAllCollapsed(true)}>
        Collapse all
      </Button>
      <span class="toolbar-spacer" />
      <div class="toolbar" role="group" aria-label="Zoom of the chart">
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          icon="zoom-out"
          aria-label="Zoom out"
          disabled={!canZoomOut}
          onClick={() => zoomBy(1 / ZOOM_STEP)}
        />
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          icon="zoom-in"
          aria-label="Zoom in"
          disabled={!canZoomIn}
          onClick={() => zoomBy(ZOOM_STEP)}
        />
        <Button size="sm" disabled={!canZoomOut} onClick={fitProject}>
          Fit the whole project
        </Button>
      </div>
    </div>
  );
}
