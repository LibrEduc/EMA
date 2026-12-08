import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fitFlyoutWidthPx, readChosenWidthPx } from "./flyout_width";

const LAPTOP_WINDOW_PX = 1280;
const RAIL_PX = 225;

describe("fitFlyoutWidthPx", () => {
  it("keeps the default width on a laptop screen", () => {
    expect(fitFlyoutWidthPx(520, LAPTOP_WINDOW_PX, RAIL_PX)).toBe(520);
  });

  it("leaves a 120 px strip of board beside a flyout dragged too wide", () => {
    expect(fitFlyoutWidthPx(5000, LAPTOP_WINDOW_PX, RAIL_PX)).toBe(935);
  });

  it("never goes below the minimum width when the window has room", () => {
    expect(fitFlyoutWidthPx(50, LAPTOP_WINDOW_PX, RAIL_PX)).toBe(220);
  });

  it("never goes below a larger minimum given by the flyout (its category badge)", () => {
    expect(fitFlyoutWidthPx(250, LAPTOP_WINDOW_PX, RAIL_PX, 319)).toBe(319);
  });

  it("takes all the room left beside the rail on a phone", () => {
    expect(fitFlyoutWidthPx(520, 360, 255)).toBe(105);
  });

  it("gets no width when the window is narrower than the rail", () => {
    expect(fitFlyoutWidthPx(520, 200, 255)).toBe(0);
  });
});

describe("readChosenWidthPx", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const storageHolding = (storedWidth: string | null) => ({
    localStorage: { getItem: () => storedWidth },
  });

  it("reads the width the student chose", () => {
    vi.stubGlobal("window", storageHolding("400"));
    expect(readChosenWidthPx()).toBe(400);
  });

  it("accepts the minimum width itself", () => {
    vi.stubGlobal("window", storageHolding("220"));
    expect(readChosenWidthPx()).toBe(220);
  });

  it("falls back to the default when nothing is stored", () => {
    vi.stubGlobal("window", storageHolding(null));
    expect(readChosenWidthPx()).toBeNull();
  });

  it("ignores a stored value that is not a usable width", () => {
    for (const storedWidth of ["wide", "219", "Infinity"]) {
      vi.stubGlobal("window", storageHolding(storedWidth));
      expect(readChosenWidthPx(), storedWidth).toBeNull();
    }
  });

  it("falls back to the default when localStorage is blocked", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
      },
    });
    expect(readChosenWidthPx()).toBeNull();
  });
});

// A bare stand-in for the DOM: the handle only needs listeners, attributes and a parent.
type FakeElement = {
  id: string;
  hidden: boolean;
  parentElement: FakeElement | null;
  style: { left: string };
  attributes: Record<string, string>;
  listeners: Record<string, (event: object) => void>;
  [other: string]: unknown;
};

function fakeElement(): FakeElement {
  const element: FakeElement = {
    id: "",
    hidden: false,
    parentElement: null,
    style: { left: "" },
    attributes: {},
    listeners: {},
    setAttribute: (name: string, value: string) => {
      element.attributes[name] = value;
    },
    addEventListener: (type: string, listener: (event: object) => void) => {
      element.listeners[type] = listener;
    },
    removeEventListener: () => undefined,
    setPointerCapture: () => undefined,
    remove: () => undefined,
    appendChild: (child: FakeElement) => {
      child.parentElement = element;
    },
  };
  return element;
}

describe("resize handle", () => {
  let handle: FakeElement | null;
  let storage: {
    getItem: () => null;
    setItem: ReturnType<typeof vi.fn<(key: string, value: string) => void>>;
    removeItem: ReturnType<typeof vi.fn<(key: string) => void>>;
  };
  let relayout: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    vi.resetModules();
    handle = null;
    storage = {
      getItem: () => null,
      setItem: vi.fn<(key: string, value: string) => void>(),
      removeItem: vi.fn<(key: string) => void>(),
    };
    relayout = vi.fn<() => void>();
    vi.stubGlobal("window", { innerWidth: LAPTOP_WINDOW_PX, localStorage: storage });
    vi.stubGlobal("document", {
      getElementById: () => handle,
      createElement: () => (handle = fakeElement()),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function openFlyoutWithHandle(isRtl: boolean, minWidthPx = 220): Promise<FakeElement> {
    const { placeResizeHandle } = await import("./flyout_width");
    placeResizeHandle(
      fakeElement() as unknown as HTMLElement,
      {
        isRtl: () => isRtl,
        railWidthPx: () => RAIL_PX,
        minWidthPx: () => minWidthPx,
        contentWidthPx: () => 940,
        relayout,
      },
      { leftPx: RAIL_PX, widthPx: 520 },
    );
    return handle!;
  }

  const press = (target: FakeElement, key: string) =>
    target.listeners.keydown({ key, preventDefault: () => undefined });

  it("widens the flyout by one step with the right arrow", async () => {
    press(await openFlyoutWithHandle(false), "ArrowRight");

    expect(storage.setItem).toHaveBeenCalledWith("ema.flyoutWidth", "544");
    expect(relayout).toHaveBeenCalledOnce();
  });

  it("narrows the flyout with the right arrow in RTL, where it opens to the left", async () => {
    press(await openFlyoutWithHandle(true), "ArrowRight");

    expect(storage.setItem).toHaveBeenCalledWith("ema.flyoutWidth", "496");
  });

  it("goes back to the default width with Home", async () => {
    press(await openFlyoutWithHandle(false), "Home");

    expect(storage.removeItem).toHaveBeenCalledWith("ema.flyoutWidth");
  });

  it("fits the widest block on double click, then comes back to the default", async () => {
    const resizeHandle = await openFlyoutWithHandle(false);

    resizeHandle.listeners.dblclick({});
    expect(storage.setItem).toHaveBeenCalledWith("ema.flyoutWidth", "935");

    resizeHandle.listeners.dblclick({});
    expect(storage.removeItem).toHaveBeenCalledWith("ema.flyoutWidth");
  });

  it("sits on the outer edge of the flyout and announces its range", async () => {
    const resizeHandle = await openFlyoutWithHandle(false);

    expect(resizeHandle.style.left).toBe("745px");
    expect(resizeHandle.attributes["aria-valuemin"]).toBe("220");
    expect(resizeHandle.attributes["aria-valuemax"]).toBe("935");
  });

  it("sits on the left edge of the flyout in RTL, where the flyout opens to the left", async () => {
    const resizeHandle = await openFlyoutWithHandle(true);

    expect(resizeHandle.style.left).toBe("225px");
  });

  it("keeps a valid range in a narrow window, when the labels need more than the minimum", async () => {
    vi.stubGlobal("window", { innerWidth: 500, localStorage: storage });

    const resizeHandle = await openFlyoutWithHandle(false, 319);

    expect(resizeHandle.attributes["aria-valuemin"]).toBe("275");
    expect(resizeHandle.attributes["aria-valuemax"]).toBe("275");
  });
});
