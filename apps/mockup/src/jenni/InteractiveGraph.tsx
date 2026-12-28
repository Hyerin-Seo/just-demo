import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Maximize2, Minimize2, Network, RotateCcw, X } from "lucide-react";
import { cx } from "@just-demo/ui";
import { openFile, useLive, vault } from "../app/store";

interface GraphNode {
  id: string;
  path: string;
  label: string;
  isCurrent: boolean;
  degree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface GraphEdge {
  source: string;
  target: string;
}

function useVaultVersion() {
  const versionRef = useRef(0);
  return useLive(
    useCallback((fn: () => void) => {
      let timer: number | null = null;
      const off = vault.subscribe((e) => {
        if (e.type !== "modify") {
          if (timer !== null) {
            window.clearTimeout(timer);
            timer = null;
          }
          versionRef.current += 1;
          fn();
          return;
        }
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          timer = null;
          versionRef.current += 1;
          fn();
        }, 1200);
      });
      return () => {
        off();
        if (timer !== null) window.clearTimeout(timer);
      };
    }, []),
    () => versionRef.current,
  );
}

function buildGraphData(activePath: string, mode: "local" | "global"): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const mdFiles = vault.getMarkdownFiles();
  const byPath = new Map(mdFiles.map((f) => [f.path, f]));
  const allEdges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  for (const f of mdFiles) {
    const links = vault.getLinks(f);
    for (const l of links) {
      if (!l.target) continue;
      const target = vault.resolveLink(l.target, f.path);
      if (!target || target.extension !== "md" || target.path === f.path) continue;
      const key = `${f.path}→${target.path}`;
      const revKey = `${target.path}→${f.path}`;
      if (!edgeKeys.has(key) && !edgeKeys.has(revKey)) {
        edgeKeys.add(key);
        allEdges.push({ source: f.path, target: target.path });
      }
    }
  }

  let includedPaths: Set<string>;
  if (mode === "local" && byPath.has(activePath)) {
    includedPaths = new Set([activePath]);
    for (const e of allEdges) {
      if (e.source === activePath) includedPaths.add(e.target);
      if (e.target === activePath) includedPaths.add(e.source);
    }
  } else {
    includedPaths = new Set(mdFiles.map((f) => f.path));
  }

  const edges = allEdges.filter((e) => includedPaths.has(e.source) && includedPaths.has(e.target));
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }

  const list = [...includedPaths];
  const nodes: GraphNode[] = list.map((p, i) => {
    const f = byPath.get(p)!;
    const isCurrent = p === activePath;
    const angle = (i / Math.max(1, list.length)) * Math.PI * 2;
    const radius = isCurrent ? 0 : mode === "local" ? 58 + (i % 3) * 14 : 90 + (i % 5) * 26;
    return {
      id: p,
      path: p,
      label: f.basename,
      isCurrent,
      degree: degree.get(p) ?? 0,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
    };
  });

  return { nodes, edges };
}

interface CanvasProps {
  activePath: string;
  mode: "local" | "global";
  expanded?: boolean;
  resetNonce: number;
  onNavigate?: () => void;
}

function InteractiveGraphCanvas({ activePath, mode, expanded = false, resetNonce, onNavigate }: CanvasProps) {
  const version = useVaultVersion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const built = useMemo(() => buildGraphData(activePath, mode), [activePath, mode, version]);
  // An edit that leaves notes and links as they were keeps the settled graph instead of starting it again.
  const signature = useMemo(
    () => JSON.stringify([mode, built.nodes.map((n) => [n.id, n.label, n.isCurrent]), built.edges]),
    [built, mode],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => built, [signature, resetNonce]);
  const simRef = useRef<{
    nodes: GraphNode[];
    edges: GraphEdge[];
    nodeMap: Map<string, GraphNode>;
    neighbors: Map<string, Set<string>>;
    panX: number;
    panY: number;
    zoom: number;
    hoveredId: string | null;
    dragNodeId: string | null;
    isPanning: boolean;
    dragMoved: boolean;
    lastX: number;
    lastY: number;
    alpha: number;
  }>({
    nodes: [],
    edges: [],
    nodeMap: new Map(),
    neighbors: new Map(),
    panX: 0,
    panY: 0,
    zoom: 1,
    hoveredId: null,
    dragNodeId: null,
    isPanning: false,
    dragMoved: false,
    lastX: 0,
    lastY: 0,
    alpha: 1,
  });

  // Reset simulation when graph data changes
  useEffect(() => {
    const nodes = data.nodes.map((n) => ({ ...n }));
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const neighbors = new Map<string, Set<string>>();
    for (const n of nodes) neighbors.set(n.id, new Set());
    for (const e of data.edges) {
      neighbors.get(e.source)?.add(e.target);
      neighbors.get(e.target)?.add(e.source);
    }
    simRef.current = {
      nodes,
      edges: data.edges,
      nodeMap,
      neighbors,
      panX: 0,
      panY: 0,
      zoom: expanded ? 1.35 : mode === "global" ? 0.68 : 0.92,
      hoveredId: null,
      dragNodeId: null,
      isPanning: false,
      dragMoved: false,
      lastX: 0,
      lastY: 0,
      alpha: 1,
    };
  }, [data, expanded, mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let width = container.clientWidth || 200;
    let height = container.clientHeight || 190;

    // Cache theme colors and refresh only when theme class changes (never 60fps getComputedStyle!)
    const readThemeColors = () => {
      const cs = getComputedStyle(document.body);
      const isDark = document.body.classList.contains("theme-dark");
      return {
        isDark,
        accent: cs.getPropertyValue("--interactive-accent").trim() || "#7c3aed",
        textNormal: cs.getPropertyValue("--text-normal").trim() || (isDark ? "#dcddde" : "#222222"),
        textMuted: cs.getPropertyValue("--text-muted").trim() || (isDark ? "#999999" : "#666666"),
        edgeBase: isDark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.13)",
        edgeDim: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.045)",
        nodeBase: isDark ? "#a3a3a3" : "#4b5563",
        nodeDim: isDark ? "rgba(163,163,163,0.22)" : "rgba(75,85,99,0.2)",
      };
    };
    let themeColors = readThemeColors();

    const scheduleDraw = () => {
      if (raf) return;
      raf = requestAnimationFrame(tick);
    };

    let hidden = false;
    const resize = () => {
      hidden = !container.clientWidth;
      if (hidden) return; // tab behind another one: drawn again when it comes back
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = container.clientWidth || 200;
      height = container.clientHeight || 190;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scheduleDraw();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    const themeMo = new MutationObserver(() => {
      themeColors = readThemeColors();
      scheduleDraw();
    });
    themeMo.observe(document.body, { attributes: true, attributeFilter: ["class"] });

    const screenToWorld = (sx: number, sy: number) => {
      const s = simRef.current;
      return {
        x: (sx - width / 2 - s.panX) / s.zoom,
        y: (sy - height / 2 - s.panY) / s.zoom,
      };
    };

    const hitTest = (sx: number, sy: number): GraphNode | null => {
      const s = simRef.current;
      const w = screenToWorld(sx, sy);
      let best: GraphNode | null = null;
      let bestDist = Infinity;
      for (const n of s.nodes) {
        const r = (n.isCurrent ? 7 : 4.2 + Math.min(n.degree, 5) * 0.45) + 6 / s.zoom;
        const dx = n.x - w.x;
        const dy = n.y - w.y;
        const d = Math.hypot(dx, dy);
        if (d <= r && d < bestDist) {
          best = n;
          bestDist = d;
        }
      }
      return best;
    };

    function tick() {
      raf = 0;
      if (!ctx || hidden) return;
      const s = simRef.current;
      const nodes = s.nodes;
      const edges = s.edges;

      // Force-directed physics step
      if (s.alpha > 0.008 || s.dragNodeId) {
        const repulsion = mode === "global" ? 1900 : 1250;
        const springLen = mode === "global" ? 64 : 62;
        const springK = 0.032;
        const centerK = 0.014;

        for (let i = 0; i < nodes.length; i++) {
          const a = nodes[i];
          for (let j = i + 1; j < nodes.length; j++) {
            const b = nodes[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let d2 = dx * dx + dy * dy;
            if (d2 < 1) {
              dx = (Math.random() - 0.5) * 2;
              dy = (Math.random() - 0.5) * 2;
              d2 = dx * dx + dy * dy;
            }
            const d = Math.sqrt(d2);
            const f = repulsion / d2;
            const fx = (dx / d) * f;
            const fy = (dy / d) * f;
            a.vx -= fx;
            a.vy -= fy;
            b.vx += fx;
            b.vy += fy;
          }
        }

        for (const e of edges) {
          const a = s.nodeMap.get(e.source);
          const b = s.nodeMap.get(e.target);
          if (!a || !b) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1;
          const f = (d - springLen) * springK;
          const fx = (dx / d) * f;
          const fy = (dy / d) * f;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        }

        for (const n of nodes) {
          if (n.id === s.dragNodeId) {
            n.vx = 0;
            n.vy = 0;
            continue;
          }
          const pull = n.isCurrent && mode === "local" ? centerK * 4.5 : centerK;
          n.vx -= n.x * pull;
          n.vy -= n.y * pull;
          n.vx *= 0.82;
          n.vy *= 0.82;
          n.x += n.vx;
          n.y += n.vy;
        }

        if (!s.dragNodeId) s.alpha *= 0.985;
      }

      const { isDark, accent, textNormal, textMuted, edgeBase, edgeDim, nodeBase, nodeDim } = themeColors;

      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.translate(width / 2 + s.panX, height / 2 + s.panY);
      ctx.scale(s.zoom, s.zoom);

      const hov = s.hoveredId;
      const hovNeighbors = hov ? s.neighbors.get(hov) : null;

      // Draw edges
      for (const e of edges) {
        const a = s.nodeMap.get(e.source);
        const b = s.nodeMap.get(e.target);
        if (!a || !b) continue;
        const connected = hov ? e.source === hov || e.target === hov : false;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineWidth = (connected ? 1.5 : 0.9) / s.zoom;
        ctx.strokeStyle = hov ? (connected ? accent : edgeDim) : edgeBase;
        ctx.stroke();
      }

      // Draw nodes
      for (const n of nodes) {
        const isHov = hov === n.id;
        const isNeighbor = hov ? hovNeighbors?.has(n.id) ?? false : false;
        const active = !hov || isHov || isNeighbor;
        const baseR = n.isCurrent ? 6.2 : 3.6 + Math.min(n.degree, 5) * 0.4;
        const r = isHov ? baseR + 1.4 : baseR;

        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        if (isHov) {
          ctx.fillStyle = accent;
        } else if (n.isCurrent) {
          ctx.fillStyle = active ? (isDark ? "#e5e7eb" : "#374151") : nodeDim;
        } else {
          ctx.fillStyle = active ? (isNeighbor && hov ? accent : nodeBase) : nodeDim;
        }
        ctx.fill();

        if (n.isCurrent && active) {
          ctx.lineWidth = 1.6 / s.zoom;
          ctx.strokeStyle = isHov ? accent : isDark ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.22)";
          ctx.stroke();
        }
      }

      // Draw labels (always visible in local/expanded mode, or on hover/high-zoom in global mode)
      const showAllLabels = mode === "local" || expanded || s.zoom >= 1.1;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const fontSize = Math.max(8.5, Math.min(11.5, 10 / Math.sqrt(s.zoom)));
      ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;

      for (const n of nodes) {
        const isHov = hov === n.id;
        const isNeighbor = hov ? hovNeighbors?.has(n.id) ?? false : false;
        if (!showAllLabels && !isHov && !isNeighbor && !n.isCurrent) continue;
        const r = n.isCurrent ? 6.2 : 3.6 + Math.min(n.degree, 5) * 0.4;
        const label = n.label.length > 22 && !isHov ? n.label.slice(0, 20) + "…" : n.label;
        ctx.fillStyle = hov
          ? isHov || isNeighbor
            ? textNormal
            : isDark
              ? "rgba(255,255,255,0.14)"
              : "rgba(0,0,0,0.14)"
          : n.isCurrent
            ? textNormal
            : textMuted;
        ctx.fillText(label, n.x, n.y + r + 3.5);
      }

      ctx.restore();
      // Only keep animating while physics is active or user is dragging; idle uses 0% CPU.
      if (s.alpha > 0.008 || s.dragNodeId || s.isPanning) {
        raf = requestAnimationFrame(tick);
      }
    }

    scheduleDraw();

    const getPos = (e: MouseEvent | PointerEvent | WheelEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onPointerDown = (e: PointerEvent) => {
      const p = getPos(e);
      const hit = hitTest(p.x, p.y);
      const s = simRef.current;
      s.lastX = p.x;
      s.lastY = p.y;
      s.dragMoved = false;
      if (hit) {
        s.dragNodeId = hit.id;
        s.alpha = Math.max(s.alpha, 0.5);
      } else {
        s.isPanning = true;
      }
      canvas.setPointerCapture(e.pointerId);
      scheduleDraw();
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = getPos(e);
      const s = simRef.current;
      const dx = p.x - s.lastX;
      const dy = p.y - s.lastY;
      if (Math.hypot(dx, dy) > 2) s.dragMoved = true;

      if (s.dragNodeId) {
        const w = screenToWorld(p.x, p.y);
        const node = s.nodeMap.get(s.dragNodeId);
        if (node) {
          node.x = w.x;
          node.y = w.y;
          s.alpha = Math.max(s.alpha, 0.35);
        }
        canvas.style.cursor = "grabbing";
        scheduleDraw();
      } else if (s.isPanning) {
        s.panX += dx;
        s.panY += dy;
        canvas.style.cursor = "grabbing";
        scheduleDraw();
      } else {
        const hit = hitTest(p.x, p.y);
        const nextHov = hit?.id ?? null;
        if (nextHov !== s.hoveredId) {
          s.hoveredId = nextHov;
          scheduleDraw();
        }
        canvas.style.cursor = hit ? "pointer" : "grab";
      }
      s.lastX = p.x;
      s.lastY = p.y;
    };

    const onPointerUp = (e: PointerEvent) => {
      const s = simRef.current;
      const clickedId = !s.dragMoved ? s.dragNodeId : null;
      s.dragNodeId = null;
      s.isPanning = false;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      if (clickedId) {
        openFile(clickedId, e.ctrlKey || e.metaKey ? "tab" : "current");
        onNavigate?.();
      }
      scheduleDraw();
    };

    const onPointerLeave = () => {
      const s = simRef.current;
      if (!s.dragNodeId && !s.isPanning && s.hoveredId !== null) {
        s.hoveredId = null;
        scheduleDraw();
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = simRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = Math.max(0.35, Math.min(3.2, s.zoom * factor));
      const p = getPos(e);
      const wx = (p.x - width / 2 - s.panX) / s.zoom;
      const wy = (p.y - height / 2 - s.panY) / s.zoom;
      s.zoom = nextZoom;
      s.panX = p.x - width / 2 - wx * s.zoom;
      s.panY = p.y - height / 2 - wy * s.zoom;
      scheduleDraw();
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      themeMo.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [data, mode, expanded, onNavigate]);

  return (
    <div ref={containerRef} className="ob-graph-canvas-wrap">
      <canvas ref={canvasRef} className="ob-graph-canvas" />
    </div>
  );
}

/**
 * Obsidian Docs / Publish style "INTERACTIVE GRAPH" widget:
 * - Force-directed physics canvas with hover neighbor highlighting, node dragging, pan/zoom, click-to-open
 * - Toggle between Local Graph (current note + neighbors) and Global Graph (entire vault)
 * - Expand into a full modal graph view
 */
export function InteractiveGraphWidget({ path }: { path: string }) {
  const [mode, setMode] = useState<"local" | "global">("local");
  const [expanded, setExpanded] = useState(false);
  const [resetNonce, setResetNonce] = useState(0);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("vibe:graph-collapsed-v1") === "1";
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("vibe:graph-collapsed-v1", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  return (
    <section className={cx("ob-graph-section", collapsed && "is-collapsed")} aria-label="Interactive Graph">
      <button
        type="button"
        className="ob-rail-heading ob-graph-toggle"
        aria-expanded={!collapsed}
        onClick={toggleCollapsed}
        title={collapsed ? "인터랙티브 그래프 펼치기" : "인터랙티브 그래프 접기"}
      >
        <span>Interactive Graph</span>
        {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
      </button>
      {!collapsed && (
      <div className="ob-graph-card">
        <div className="ob-graph-controls">
          <button
            type="button"
            className={cx("ob-graph-btn", mode === "global" && "is-active")}
            title={mode === "global" ? "로컬 그래프로 전환" : "전체 볼트 그래프 보기"}
            aria-label={mode === "global" ? "로컬 그래프로 전환" : "전체 볼트 그래프 보기"}
            onClick={() => setMode((m) => (m === "local" ? "global" : "local"))}
          >
            <Network size={13} />
          </button>
          <button
            type="button"
            className="ob-graph-btn"
            title="그래프 크게 보기"
            aria-label="그래프 크게 보기"
            onClick={() => setExpanded(true)}
          >
            <Maximize2 size={13} />
          </button>
        </div>

        <InteractiveGraphCanvas activePath={path} mode={mode} resetNonce={resetNonce} />

        <div className="ob-graph-watermark">
          {mode === "global" ? "Global graph" : "Interactive graph"}
        </div>
      </div>
      )}

      {expanded && (
        <div className="jenni-modal-backdrop" onClick={() => setExpanded(false)}>
          <div className="ob-graph-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ob-graph-modal-head">
              <div className="ob-graph-modal-title">
                <Network size={15} />
                <span>Interactive Graph</span>
                <div className="ob-graph-mode-pills">
                  <button
                    type="button"
                    className={cx(mode === "local" && "is-active")}
                    onClick={() => setMode("local")}
                  >
                    Local
                  </button>
                  <button
                    type="button"
                    className={cx(mode === "global" && "is-active")}
                    onClick={() => setMode("global")}
                  >
                    Global
                  </button>
                </div>
              </div>
              <div className="ob-graph-modal-actions">
                <button
                  type="button"
                  className="jenni-panel-icon-btn"
                  title="위치 초기화"
                  onClick={() => setResetNonce((n) => n + 1)}
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  type="button"
                  className="jenni-panel-icon-btn"
                  title="축소"
                  onClick={() => setExpanded(false)}
                >
                  <Minimize2 size={14} />
                </button>
                <button
                  type="button"
                  className="jenni-panel-icon-btn"
                  title="닫기"
                  onClick={() => setExpanded(false)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="ob-graph-modal-body">
              <InteractiveGraphCanvas
                activePath={path}
                mode={mode}
                expanded
                resetNonce={resetNonce}
                onNavigate={() => setExpanded(false)}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
