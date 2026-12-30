import {
  Component,
  createContext,
  lazy,
  memo,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { sitePath } from "../sitePath";
import marbleCutout from "../../assets/menu/seasonal/marble-cutout.png";
import { MenuBrandMark } from "./MenuBrandMark";
import { useMenuNavigation } from "./MenuRuntime";
import { SeasonalFeature } from "./SeasonalFeature.jsx";
import { Snowfall, winter } from "../winter/Winter";
import { catalogWithoutSeasonal, findSeasonalProduct, VELOUR_FEATURE } from "./seasonalFeature.mjs";

const LazyMetalFx = lazy(() =>
  import("metal-fx").then(({ MetalFx }) => ({ default: MetalFx })),
);

const SeasonalMotionContext = createContext(false);
const SnowcapContext = createContext(null);

function isMarbleBrownie(item) {
  return item.metadata?.marbleBrownie === true || item.name === "ماربل براونی";
}

// Sample without replacement so even a short menu gets close to 40%.
function pickSnowcaps(entries) {
  const ids = entries.map(entry => entry.id);
  const selected = new Map();
  const count = Math.round(ids.length * .4);
  for (let i = 0; i < count; i++) {
    const index = Math.floor(Math.random() * ids.length);
    const [id] = ids.splice(index, 1);
    selected.set(id, Math.random() < .5 ? "left" : "right");
  }
  return selected;
}

const MARBLE_IMAGE = { src: marbleCutout, width: 850, height: 774 };

const PLACEHOLDER_IMAGE = {
  src: sitePath("assets/menu/opt/item-placeholder.webp"),
  srcSet: [
    `${sitePath("assets/menu/opt/item-placeholder-300.webp")} 300w`,
    `${sitePath("assets/menu/opt/item-placeholder.webp")} 600w`,
  ].join(", "),
  width: 600,
  height: 600,
};
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const MOBILE_MENU_QUERY = "(max-width: 759px)";
const METAL_RULE_STYLE = {
  display: "flex",
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  pointerEvents: "none",
};
const MENU_VIEW_STORAGE_KEY = "l-cafe.menu-view";
const MENU_VIEW_STORAGE_VERSION = 1;
const MENU_VIEW_GRID = "grid";
const MENU_VIEW_LIST = "list";
const VALID_MENU_VIEWS = new Set([MENU_VIEW_GRID, MENU_VIEW_LIST]);

let metalFxCapability;

function supportsMetalFx() {
  if (metalFxCapability !== undefined) return metalFxCapability;

  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: true })
      || canvas.getContext("experimental-webgl", {
        failIfMajorPerformanceCaveat: true,
      });

    metalFxCapability = Boolean(gl);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    metalFxCapability = false;
  }

  return metalFxCapability;
}

class MetalFxBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    metalFxCapability = false;
    if (import.meta.env.DEV) {
      console.warn("Metal-FX disabled after initialization failure.", error);
    }
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

function SafeMetalFx(props) {
  const sceneActive = useContext(SeasonalMotionContext);
  const markerRef = useRef(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const host = markerRef.current?.parentElement;
    if (!host || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      // Initialize on first approach. MetalFx already pauses outside the viewport
      // and on hidden tabs; keeping visited instances avoids shader recreation.
      setActive(true);
      observer.disconnect();
    }, { rootMargin: "120px" });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <span ref={markerRef} hidden aria-hidden="true" />
      {active && supportsMetalFx() ? (
        <MetalFxBoundary>
          <Suspense fallback={null}>
            <LazyMetalFx {...props} paused={props.paused || sceneActive} />
          </Suspense>
        </MetalFxBoundary>
      ) : null}
    </>
  );
}

function useDeferredEnhancement(enabled) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setReady(false);
      return undefined;
    }

    let cancelled = false;
    let idleCallback;
    let fallback;
    let paintFrame;
    const reveal = () => { if (!cancelled) setReady(true); };
    const schedule = () => {
      if (cancelled) return;
      if ("requestIdleCallback" in window) {
        idleCallback = window.requestIdleCallback(reveal, { timeout: 1400 });
      } else {
        fallback = window.setTimeout(reveal, 700);
      }
    };
    const hero = document.querySelector(".seasonal-flight img, .seasonal-static");
    if (hero) {
      // Paint the product before mounting the rest of the catalog or shaders.
      Promise.allSettled([hero.decode(), document.fonts?.ready]).then(() => {
        if (cancelled) return;
        paintFrame = requestAnimationFrame(() => {
          paintFrame = requestAnimationFrame(schedule);
        });
      });
    } else {
      schedule();
    }
    return () => {
      cancelled = true;
      window.cancelIdleCallback?.(idleCallback);
      window.clearTimeout(fallback);
      window.cancelAnimationFrame(paintFrame);
    };
  }, [enabled]);

  return ready;
}

function useElementFrame(elementRef, enabled) {
  const [frame, setFrame] = useState(null);

  useLayoutEffect(() => {
    if (!enabled) {
      setFrame(null);
      return undefined;
    }

    const element = elementRef.current;
    const anchor = element?.parentElement;
    if (!element || !anchor) return undefined;

    let animationFrame = 0;
    const measure = () => {
      animationFrame = 0;
      const elementRect = element.getBoundingClientRect();
      const anchorRect = anchor.getBoundingClientRect();
      const nextFrame = {
        position: "absolute",
        left: elementRect.left - anchorRect.left,
        top: elementRect.top - anchorRect.top,
        width: elementRect.width,
        height: elementRect.height,
        pointerEvents: "none",
      };

      setFrame((currentFrame) => {
        if (
          currentFrame
          && Math.abs(currentFrame.left - nextFrame.left) < 0.01
          && Math.abs(currentFrame.top - nextFrame.top) < 0.01
          && Math.abs(currentFrame.width - nextFrame.width) < 0.01
          && Math.abs(currentFrame.height - nextFrame.height) < 0.01
        ) {
          return currentFrame;
        }
        return nextFrame;
      });
    };
    const scheduleMeasure = () => {
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(measure);
    };
    const resizeObserver = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(scheduleMeasure);

    resizeObserver?.observe(element);
    window.addEventListener("resize", scheduleMeasure, { passive: true });
    window.visualViewport?.addEventListener("resize", scheduleMeasure, {
      passive: true,
    });
    document.fonts?.addEventListener?.("loadingdone", scheduleMeasure);
    measure();

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
      window.visualViewport?.removeEventListener("resize", scheduleMeasure);
      document.fonts?.removeEventListener?.("loadingdone", scheduleMeasure);
      if (animationFrame) cancelAnimationFrame(animationFrame);
    };
  }, [elementRef, enabled]);

  return frame;
}

function hasDisplayText(value) {
  return value !== null
    && value !== undefined
    && String(value).trim().length > 0;
}

function useMediaQuery(queryText) {
  const [matches, setMatches] = useState(
    () => window.matchMedia?.(queryText).matches ?? false,
  );

  useEffect(() => {
    const query = window.matchMedia?.(queryText);
    if (!query) return undefined;
    const update = () => setMatches(query.matches);
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, [queryText]);

  return matches;
}

function readMenuViewPreference() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(MENU_VIEW_STORAGE_KEY));
    return stored?.version === MENU_VIEW_STORAGE_VERSION
      && VALID_MENU_VIEWS.has(stored.view)
      ? stored.view
      : MENU_VIEW_GRID;
  } catch {
    return MENU_VIEW_GRID;
  }
}

function writeMenuViewPreference(view) {
  try {
    window.localStorage.setItem(
      MENU_VIEW_STORAGE_KEY,
      JSON.stringify({ version: MENU_VIEW_STORAGE_VERSION, view }),
    );
  } catch {
    // The view still changes when storage is disabled or unavailable.
  }
}

const CategoryMetalRule = memo(function CategoryMetalRule({
  enhancedMetalFx,
  metalFxReady,
  reducedMotion,
}) {
  return (
    <div
      className="category-rule"
      data-metal-fx-package="metal-fx"
      aria-hidden="true"
    >
      <span className="category-rule-base" />
      {metalFxReady ? (
        <SafeMetalFx
          variant="button"
          preset="silver"
          theme="light"
          strength={enhancedMetalFx ? 0.96 : 0.58}
          paused={reducedMotion}
          borderRadius={999}
          ringCssPx={enhancedMetalFx ? 1.2 : 0.75}
          shaderScale={enhancedMetalFx ? 1.2 : 2.4}
          disableGlow={!enhancedMetalFx}
          normalizeHostStyles={false}
          className="category-rule-fx"
          style={METAL_RULE_STYLE}
        >
          <span className="category-rule-metal-host" />
        </SafeMetalFx>
      ) : null}
    </div>
  );
});

const CategoryHeader = memo(function CategoryHeader({
  category,
  enhancedMetalFx,
  metalFxReady,
  reducedMotion,
}) {
  const snowcap = useContext(SnowcapContext)?.rules.get(category.id);
  return (
    <div className="cat-head" data-snowcap={snowcap}>
      <CategoryMetalRule
        enhancedMetalFx={enhancedMetalFx}
        metalFxReady={metalFxReady}
        reducedMotion={reducedMotion}
      />
      <h2 id={category.id} tabIndex="-1">
        {category.title}
        {winter && <span className="winter-crystal" aria-hidden="true" />}
      </h2>
      <p>{category.intro}</p>
    </div>
  );
});

// Featured treatment; driven by the published `featured` state of a menu item.
function FeaturedPhotoTreatment() {
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const metalFxReady = useDeferredEnhancement(!reducedMotion);
  const showMetal = metalFxReady && !reducedMotion;

  return (
    <span className="featured-photo-mount">
      <span className="cold-brew-photo-frame cold-brew-photo-frame-refined" aria-hidden="true">
        {showMetal ? (
          <SafeMetalFx
            variant="button"
            // Preset/theme are shared by metal-fx; keep the other menu effects intact.
            preset="silver"
            theme="light"
            strength={1}
            ringCssPx={3}
            shaderScale={2.4}
            scale={1.5}
            normalizeHostStyles={false}
            className="cold-brew-photo-metal"
            style={METAL_RULE_STYLE}
          >
            <span className="cold-brew-photo-metal-host" />
          </SafeMetalFx>
        ) : null}
      </span>
      <span className="cold-brew-photo-label">
        <span className="cold-brew-photo-label-text">پیشنهاد ویژه</span>
        {showMetal ? (
          <SafeMetalFx
            variant="button"
            preset="silver"
            theme="light"
            strength={1}
            ringCssPx={2.5}
            shaderScale={1.8}
            borderRadius={2}
            normalizeHostStyles={false}
            className="cold-brew-label-metal"
            style={METAL_RULE_STYLE}
            aria-hidden="true"
          >
            <span className="cold-brew-label-metal-host" />
          </SafeMetalFx>
        ) : null}
      </span>
    </span>
  );
}

const ProductPhoto = memo(function ProductPhoto({ eager, item, priority }) {
  const imageRef = useRef(null);
  const photoRef = useRef(null);
  const [nearby, setNearby] = useState(() =>
    eager || typeof IntersectionObserver === "undefined");
  const [ready, setReady] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [terminalFallback, setTerminalFallback] = useState(false);
  const marble = isMarbleBrownie(item);
  const snowcap = useContext(SnowcapContext)?.photos.get(item.id);
  const photo = fallback ? PLACEHOLDER_IMAGE : item.image || (marble ? MARBLE_IMAGE : PLACEHOLDER_IMAGE);
  const usingPlaceholder = photo === PLACEHOLDER_IMAGE;
  const featured = item.featured === true && !marble;
  const loadImage = eager || nearby;

  useEffect(() => {
    if (loadImage) return undefined;
    // Native lazy-loading can fetch several screens of menu photos, competing
    // with the entry artwork. Reveal URLs only as the customer approaches.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNearby(true);
      observer.disconnect();
    }, { rootMargin: "600px" });
    observer.observe(photoRef.current);
    return () => observer.disconnect();
  }, [loadImage]);

  useEffect(() => {
    setFallback(false);
    setReady(false);
    setTerminalFallback(false);
  }, [item.image?.src]);

  useEffect(() => {
    if (imageRef.current?.complete && imageRef.current.naturalWidth > 0) {
      setReady(true);
    }
  }, [photo.src]);

  return (
    <div ref={photoRef} className="item-photo t-avatar" data-ready={ready ? "" : undefined}
      data-snowcap={usingPlaceholder || terminalFallback ? undefined : snowcap}
      data-cutout={photo === MARBLE_IMAGE ? "" : undefined}
      data-featured-frame={featured ? "refined" : undefined}>
      {terminalFallback ? (
        <span className="item-photo-empty" aria-hidden="true" />
      ) : (
        <picture>
        <img
          ref={imageRef}
          src={loadImage ? photo.src : undefined}
          srcSet={loadImage ? photo.srcSet || undefined : undefined}
          sizes="(max-width: 420px) calc(50vw - 15px), (max-width: 759px) calc(46vw - 5px), (max-width: 899px) calc(46vw - 9px), (max-width: 1199px) calc(441px - 4vw), 393px"
          width={photo.width || 600}
          height={photo.height || 600}
          alt=""
          decoding="async"
          loading={eager ? undefined : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          onLoad={() => setReady(true)}
          onError={() => {
            if (!usingPlaceholder) {
              setReady(false);
              setFallback(true);
              return;
            }
            setReady(true);
            setTerminalFallback(true);
          }}
        />
        </picture>
      )}
      {featured ? <FeaturedPhotoTreatment /> : null}
    </div>
  );
});

function ProductDescription({ description }) {
  return <p>{description}</p>;
}

function VariantList({ item }) {
  return (
    <dl className="opts" aria-label={`گزینه‌های ${item.name}`}>
      {item.options.map((option) => (
        <div key={`${option.label}-${option.code}`} className="opts-option">
          <dt className="opts-option-label">{option.label}</dt>
          <dd className="opts-option-price">{option.price}</dd>
        </div>
      ))}
    </dl>
  );
}

const ProductCard = memo(function ProductCard({ eager, item, priority }) {
  const hasOptions = item.options.length > 0;
  const hasPrice = hasDisplayText(item.price);

  return (
    <article className="item">
      <ProductPhoto eager={eager} item={item} priority={priority} />
      <div className="item-body">
        <div className="item-heading">
          <h3>{item.name}</h3>
        </div>
        <ProductDescription description={item.description} />
        {!hasOptions && hasPrice
          ? <strong className="item-price">{item.price}</strong>
          : null}
        {hasOptions ? <VariantList item={item} /> : null}
      </div>
    </article>
  );
});

const ProductGrid = memo(function ProductGrid({ category, firstCategory }) {
  return (
    <div className="grid">
      {category.items.map((item, index) => (
        <ProductCard
          key={item.id}
          item={item}
          eager={firstCategory && index < 2}
          priority={firstCategory && index < 2}
        />
      ))}
    </div>
  );
});

const AddOnList = memo(function AddOnList({ items }) {
  return (
    <dl className="addons">
      {items.map((item) => (
        <div key={item.name}>
          <dt>{item.name}</dt>
          {hasDisplayText(item.price) ? <dd>{item.price}</dd> : null}
        </div>
      ))}
    </dl>
  );
});

const CategorySection = memo(function CategorySection({
  category,
  enhancedMetalFx,
  firstCategory,
  metalFxReady,
  reducedMotion,
  registerSection,
}) {
  return (
    <section
      ref={(node) => registerSection(category.id, node)}
      className="cat"
      aria-labelledby={category.id}
    >
      <CategoryHeader
        category={category}
        enhancedMetalFx={enhancedMetalFx}
        metalFxReady={metalFxReady}
        reducedMotion={reducedMotion}
      />
      {category.layout === "addons" ? (
        <AddOnList items={category.items} />
      ) : (
        <ProductGrid category={category} firstCategory={firstCategory} />
      )}
    </section>
  );
});

function CategoryNavigation({
  activeId,
  categories,
  linkRefs,
  navRef,
  onClose,
  onSelect,
  open,
}) {
  return (
    <nav
      ref={navRef}
      className="category-nav"
      id="category-nav"
      aria-labelledby="category-nav-title"
      hidden={!open}
    >
      <div className="category-nav-head">
        <h2 id="category-nav-title">فهرست منو</h2>
        <button className="nav-close" type="button" onClick={() => onClose(true)}>
          بستن
        </button>
      </div>
      <div className="category-links">
        {categories.map((category) => {
          const active = category.id === activeId;
          return (
            <a
              key={category.id}
              ref={(node) => {
                if (node) linkRefs.current.set(category.id, node);
                else linkRefs.current.delete(category.id);
              }}
              className={active ? "on" : undefined}
              href={`#${category.id}`}
              aria-current={active ? "location" : undefined}
              onClick={(event) => onSelect(event, category.id)}
            >
              <i aria-hidden="true" />
              <span>{category.title}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}

const MenuFooter = memo(function MenuFooter() {
  return (
    <footer className="foot">
      <div className="foot-inner">
        <img
          src={sitePath("assets/brand/l-cafe-full-white.svg")}
          alt="ال کافه"
        />
        <div className="foot-contact">
          <a href="tel:+989130005767">
            <bdi dir="ltr">09130005767</bdi>
          </a>
          <a
            href="https://www.instagram.com/lcafe.esf/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="اینستاگرام ال کافه"
          >
            <bdi>@lcafe.esf</bdi>
          </a>
        </div>
        <a className="foot-back" href={sitePath("index.html")}>
          بازگشت به صفحه اصلی
        </a>
      </div>
    </footer>
  );
});

export const MenuMasthead = memo(function MenuMasthead() {
  return (
    <header className="menu-masthead">
      <a className="menu-back-link" href={sitePath("index.html")}>بازگشت</a>
      <MenuBrandMark />
    </header>
  );
});

const MenuIndexTrigger = memo(function MenuIndexTrigger({
  activeTitle,
  metalFxReady,
  navOpen,
  onToggle,
  reducedMotion,
  triggerRef,
}) {
  const triggerFrame = useElementFrame(triggerRef, metalFxReady);

  return (
    <div className="category-trigger-anchor">
      <button
        ref={triggerRef}
        className="category-trigger"
        type="button"
        aria-expanded={navOpen}
        aria-controls="category-nav"
        onClick={onToggle}
      >
        <span className="category-trigger-label">فهرست</span>
        <span className="category-trigger-current" aria-hidden="true">
          {activeTitle}
        </span>
      </button>
      {triggerFrame ? (
        <SafeMetalFx
          variant="button"
          preset="silver"
          theme="light"
          strength={0.94}
          paused={reducedMotion}
          borderRadius={2}
          ringCssPx={1.15}
          shaderScale={1.25}
          normalizeHostStyles={false}
          className="category-trigger-metal"
          style={triggerFrame}
          aria-hidden="true"
        >
          <span className="category-trigger-metal-host" />
        </SafeMetalFx>
      ) : null}
    </div>
  );
});

const MenuViewSwitch = memo(function MenuViewSwitch({ onSelect, view }) {
  return (
    <div className="menu-view-switch" role="group" aria-label="نحوه نمایش منو">
      <button
        className="menu-view-option"
        type="button"
        aria-label="نمای دو ستونه"
        aria-pressed={view === MENU_VIEW_GRID}
        onClick={() => onSelect(MENU_VIEW_GRID)}
      >
        <svg viewBox="0 0 18 18" aria-hidden="true">
          <rect x="2.5" y="2.5" width="5" height="5" rx="0.5" />
          <rect x="10.5" y="2.5" width="5" height="5" rx="0.5" />
          <rect x="2.5" y="10.5" width="5" height="5" rx="0.5" />
          <rect x="10.5" y="10.5" width="5" height="5" rx="0.5" />
        </svg>
      </button>
      <button
        className="menu-view-option"
        type="button"
        aria-label="نمای فهرستی"
        aria-pressed={view === MENU_VIEW_LIST}
        onClick={() => onSelect(MENU_VIEW_LIST)}
      >
        <svg viewBox="0 0 18 18" aria-hidden="true">
          <path d="M3 4h12M3 9h12M3 14h12" />
        </svg>
      </button>
    </div>
  );
});

export function MenuApp({
  categories,
  focusOnMount = false,
  onRefresh,
  snapshotSource = "current",
}) {
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const enhancedMetalFx = useMediaQuery(MOBILE_MENU_QUERY);
  const metalFxReady = useDeferredEnhancement(true);
  const [menuView, setMenuView] = useState(readMenuViewPreference);
  const [catalogRequested, setCatalogRequested] = useState(false);
  const seasonalItem = findSeasonalProduct(categories) ?? VELOUR_FEATURE;
  const catalogCategories = useMemo(() => catalogWithoutSeasonal(categories), [categories]);
  const hasSeasonalIntro = categories.length > 0;
  const [sceneActive, setSceneActive] = useState(hasSeasonalIntro && enhancedMetalFx && !reducedMotion);
  useEffect(() => {
    let last;
    const update = () => {
      const end = Number(document.querySelector('.seasonal-feature')?.dataset.motionEnd) || 360;
      const active = hasSeasonalIntro && enhancedMetalFx && !reducedMotion && window.scrollY < end;
      if (active !== last) { last = active; setSceneActive(active); }
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [hasSeasonalIntro, enhancedMetalFx, reducedMotion]);
  const deferCatalog = hasSeasonalIntro && !window.location.hash
    && !metalFxReady && !catalogRequested;
  const viewAnchorRef = useRef(null);
  const navigation = useMenuNavigation({
    categories: catalogCategories,
    focusOnMount,
    reducedMotion,
    hasSeasonalIntro,
  });
  // Choose once per visit, before deferred rendering and image loading start.
  const [snowcaps] = useState(() => {
    if (!winter) return null;
    const groups = navigation.renderableCategories;
    const photos = groups.flatMap(group => group.layout === "addons" ? [] :
      group.items.filter(item => item.image || isMarbleBrownie(item)));
    return { rules: pickSnowcaps(groups), photos: pickSnowcaps(photos) };
  });

  const selectMenuView = useCallback((nextView) => {
    if (!VALID_MENU_VIEWS.has(nextView) || nextView === menuView) return;

    const activeSection = navigation.sectionRefs.current.get(navigation.activeId);
    viewAnchorRef.current = activeSection
      ? { element: activeSection, top: activeSection.getBoundingClientRect().top }
      : null;
    writeMenuViewPreference(nextView);
    setMenuView(nextView);
  }, [menuView, navigation.activeId, navigation.sectionRefs]);

  useLayoutEffect(() => {
    const anchor = viewAnchorRef.current;
    viewAnchorRef.current = null;
    if (!anchor?.element?.isConnected) return;

    const topDelta = anchor.element.getBoundingClientRect().top - anchor.top;
    if (Math.abs(topDelta) > 0.5) window.scrollBy(0, topDelta);
  }, [menuView]);

  return (
    <SeasonalMotionContext.Provider value={sceneActive}>
      {winter && <Snowfall scene="menu" />}
      <a className="skip" href="#menu">
        رفتن به منو
      </a>
      <div ref={navigation.discoveryRef} className="menu-discovery" data-winter={winter || undefined}>
        <MenuIndexTrigger
          activeTitle={navigation.activeTitle}
          metalFxReady={metalFxReady}
          navOpen={navigation.navOpen}
          onToggle={() => {
            setCatalogRequested(true);
            navigation.toggleNavigation();
          }}
          reducedMotion={reducedMotion}
          triggerRef={navigation.triggerRef}
        />
        <MenuViewSwitch onSelect={selectMenuView} view={menuView} />
      </div>
      <main id="menu" data-menu-view={menuView} data-winter={winter || undefined}>
        <MenuMasthead />
        {snapshotSource === "previous" ? (
          <aside
            className="menu-fallback-notice"
            aria-labelledby="menu-fallback-title"
          >
            <div>
              <h2 id="menu-fallback-title">آخرین نسخه ذخیره‌شده</h2>
              <p>نسخه تازه منو موقتاً در دسترس نیست؛ آخرین نسخه ذخیره‌شده نمایش داده می‌شود.</p>
            </div>
            {onRefresh ? (
              <button type="button" onClick={onRefresh}>
                به‌روزرسانی منو
              </button>
            ) : null}
          </aside>
        ) : null}
        {hasSeasonalIntro ? (
          <SeasonalFeature item={seasonalItem} reducedMotion={reducedMotion || !enhancedMetalFx} />
        ) : null}
        <SnowcapContext.Provider value={snowcaps}>
          {navigation.renderableCategories.map((category, index) => index > 0 && deferCatalog ? null : (
            <CategorySection
              key={category.id}
              category={category}
              enhancedMetalFx={enhancedMetalFx}
              firstCategory={index === 0 && !hasSeasonalIntro}
              metalFxReady={metalFxReady}
              reducedMotion={reducedMotion}
              registerSection={navigation.registerSection}
            />
          ))}
        </SnowcapContext.Provider>
      </main>
      <CategoryNavigation
        activeId={navigation.activeId}
        categories={navigation.renderableCategories}
        linkRefs={navigation.linkRefs}
        navRef={navigation.navRef}
        onClose={navigation.closeNavigation}
        onSelect={navigation.selectCategory}
        open={navigation.navOpen}
      />
      <MenuFooter />
    </SeasonalMotionContext.Provider>
  );
}
