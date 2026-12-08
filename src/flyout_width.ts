/**
 * Width of the block flyout: the same for every category (it no longer jumps from one category
 * to the next), chosen by the student with a handle on its edge and kept in localStorage.
 * Blocks wider than the flyout are cut, as in Scratch: a double click on the handle fits them.
 */

const FLYOUT_WIDTH_KEY = "ema.flyoutWidth";
const HANDLE_ID = "ema-flyout-resize";

// Fits the widest "Boucles" block (477 px), the widest of the blocks students use the most.
export const DEFAULT_FLYOUT_WIDTH_PX = 520;
export const MIN_FLYOUT_WIDTH_PX = 220;
// Board strip that stays visible beside the flyout, to drop a block on.
export const BOARD_KEPT_PX = 120;
export const KEY_STEP_PX = 24;

/**
 * Flyout width for a wanted width, kept inside the room the window leaves beside the rail.
 * On a phone the room is smaller than the minimum: the flyout then takes all of it.
 */
export function fitFlyoutWidthPx(
  wantedWidthPx: number,
  windowWidthPx: number,
  railWidthPx: number,
  minWidthPx = MIN_FLYOUT_WIDTH_PX,
): number {
  const roomPx = Math.max(0, windowWidthPx - railWidthPx);
  const maxWidthPx = Math.max(roomPx - BOARD_KEPT_PX, Math.min(minWidthPx, roomPx));
  return Math.round(Math.min(Math.max(wantedWidthPx, minWidthPx), maxWidthPx));
}

/** Width the student chose, or null to use the default. */
export function readChosenWidthPx(): number | null {
  try {
    const storedWidthPx = Number(window.localStorage.getItem(FLYOUT_WIDTH_KEY));
    return Number.isFinite(storedWidthPx) && storedWidthPx >= MIN_FLYOUT_WIDTH_PX
      ? storedWidthPx
      : null;
  } catch {
    return null;
  }
}

function storeChosenWidthPx(widthPx: number | null): void {
  try {
    if (widthPx === null) {
      window.localStorage.removeItem(FLYOUT_WIDTH_KEY);
    } else {
      window.localStorage.setItem(FLYOUT_WIDTH_KEY, String(Math.round(widthPx)));
    }
  } catch {
    // localStorage unavailable: the width only lasts until the page reloads.
  }
}

let chosenWidthPx: number | null = readChosenWidthPx();

/** What the handle needs from the flyout. */
export type ResizableFlyout = {
  isRtl: () => boolean;
  railWidthPx: () => number;
  /** Narrowest the flyout may get (its category badge must fit). */
  minWidthPx: () => number;
  /** Width of the widest block shown, margins included. */
  contentWidthPx: () => number;
  /** Lays the flyout out again at currentFlyoutWidthPx(). */
  relayout: () => void;
};

/** Width the flyout should take now, for this window. */
export function currentFlyoutWidthPx(flyout: ResizableFlyout): number {
  return fitFlyoutWidthPx(
    chosenWidthPx ?? DEFAULT_FLYOUT_WIDTH_PX,
    window.innerWidth,
    flyout.railWidthPx(),
    flyout.minWidthPx(),
  );
}

// Texts come from i18n.ts through setFlyoutResizeCopy (called by main.ts for every language).
let resizeCopy: { label: string; hint: string } | null = null;

export function setFlyoutResizeCopy(copy: { label: string; hint: string }): void {
  resizeCopy = copy;
  applyResizeCopy(document.getElementById(HANDLE_ID));
}

function applyResizeCopy(handle: HTMLElement | null): void {
  if (handle && resizeCopy) {
    handle.setAttribute("aria-label", resizeCopy.label);
    handle.title = resizeCopy.hint;
  }
}

/**
 * Places the handle on the flyout's outer edge (created on first call), or hides it.
 * flyoutBox is the flyout's box relative to the injection div, null when the flyout is hidden.
 */
export function placeResizeHandle(
  injectionDiv: HTMLElement,
  flyout: ResizableFlyout,
  flyoutBox: { leftPx: number; widthPx: number } | null,
): void {
  const handle = ensureResizeHandle(injectionDiv, flyout);
  if (!flyoutBox) {
    handle.hidden = true;
    return;
  }
  handle.hidden = false;
  const edgePx = flyout.isRtl() ? flyoutBox.leftPx : flyoutBox.leftPx + flyoutBox.widthPx;
  handle.style.left = `${Math.round(edgePx)}px`;
  const minWidthPx = flyout.minWidthPx();
  const maxWidthPx = fitFlyoutWidthPx(Infinity, window.innerWidth, flyout.railWidthPx(), minWidthPx);
  handle.setAttribute("aria-valuenow", String(Math.round(flyoutBox.widthPx)));
  handle.setAttribute("aria-valuemin", String(Math.min(minWidthPx, maxWidthPx)));
  handle.setAttribute("aria-valuemax", String(maxWidthPx));
  handle.setAttribute("aria-valuetext", `${Math.round(flyoutBox.widthPx)} px`);
}

function ensureResizeHandle(injectionDiv: HTMLElement, flyout: ResizableFlyout): HTMLDivElement {
  const existing = document.getElementById(HANDLE_ID) as HTMLDivElement | null;
  if (existing?.parentElement === injectionDiv) {
    return existing;
  }
  // A language change rebuilds the workspace: drop the handle of the old one.
  existing?.remove();

  const handle = document.createElement("div");
  handle.id = HANDLE_ID;
  handle.className = "emaFlyoutResize";
  // Reached with Tab when the flyout is pinned open: an unpinned flyout closes as soon as
  // the focus leaves it, like any other click outside it.
  handle.tabIndex = 0;
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-orientation", "vertical");
  applyResizeCopy(handle);
  injectionDiv.appendChild(handle);

  const setWidth = (widthPx: number | null) => {
    chosenWidthPx =
      widthPx === null
        ? null
        : fitFlyoutWidthPx(widthPx, window.innerWidth, flyout.railWidthPx(), flyout.minWidthPx());
    storeChosenWidthPx(chosenWidthPx);
    flyout.relayout();
  };
  const shownWidthPx = () => currentFlyoutWidthPx(flyout);
  // Dragging right widens the flyout in LTR; in RTL the flyout opens to the left.
  const outward = () => (flyout.isRtl() ? -1 : 1);

  // A mouse press would move the focus to the handle, out of the flyout, which closes it.
  handle.addEventListener("mousedown", (event) => event.preventDefault());
  handle.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const startXPx = event.clientX;
    const startWidthPx = shownWidthPx();
    const onMove = (move: PointerEvent) =>
      setWidth(startWidthPx + outward() * (move.clientX - startXPx));
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  });
  // Double click: fit the widest block shown, or come back to the default once fitted.
  handle.addEventListener("dblclick", () => {
    const fittedWidthPx = fitFlyoutWidthPx(
      flyout.contentWidthPx(),
      window.innerWidth,
      flyout.railWidthPx(),
      flyout.minWidthPx(),
    );
    setWidth(shownWidthPx() === fittedWidthPx ? null : fittedWidthPx);
  });
  handle.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      const towardsRight = event.key === "ArrowRight" ? 1 : -1;
      setWidth(shownWidthPx() + towardsRight * outward() * KEY_STEP_PX);
      event.preventDefault();
      return;
    }
    if (event.key === "Home") {
      setWidth(null);
      event.preventDefault();
    }
  });
  return handle;
}
