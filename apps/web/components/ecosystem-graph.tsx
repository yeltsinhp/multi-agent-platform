"use client";

import { useState } from "react";
import { ReactFlow, Controls, MiniMap, Background, MarkerType } from "@xyflow/react";
import type { Snapshot } from "@multi-agent-platform/ecosystem-analyzer/contracts";
import { analyzeGraph, inScope } from "@multi-agent-platform/ecosystem-analyzer";
import "@xyflow/react/style.css";

export function relationStatus(edge: Snapshot["edges"][number]) {
  if (edge.outdated) return "OUTDATED";
  if (edge.review !== "PENDING") return edge.review;
  return edge.source;
}

export function EcosystemGraph({ snapshot }: { snapshot: Snapshot }) {
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState("");
  const [target, setTarget] = useState("");
  const [scope, setScope] = useState<"CONFIRMED" | "EXPANDED">("CONFIRMED");
  const visible = snapshot.edges.filter(({ type }) => !filter || filter === type);
  const graph = analyzeGraph(snapshot.nodes.map(({ id }) => id), visible.filter((edge) => inScope(edge, scope)));
  const impact = target && snapshot.nodes.some(({ id }) => id === target) ? graph.walk(target, "CONSUMERS") : null;
  const styles: Record<string, string> = { DECLARED: "6 3", DETECTED: "2 3", OUTDATED: "8 3 2 3", REJECTED: "1 5" };
  const nodes = snapshot.nodes.map((item, index) => {
    const notes = [
      item.kind === "PROJECT" ? "Proyecto" : "Sistema externo",
      ...(item.archived ? ["Archivado"] : []),
      ...(graph.isolated.includes(item.id) ? ["Aislado"] : []),
      ...(graph.cycles.some((cycle) => cycle.includes(item.id)) ? ["Ciclo"] : []),
      ...(target === item.id ? ["Objetivo"] : []),
      ...(impact?.direct.some(({ id }) => id === item.id) ? ["Impacto directo"] : []),
      ...(impact?.transitive.some(({ id }) => id === item.id) ? ["Impacto transitivo"] : []),
    ];
    return { id: item.id, position: { x: (index % 4) * 240, y: Math.floor(index / 4) * 150 },
      data: { label: <><strong>{item.name}</strong><br />{notes.join(" · ")}</> },
      style: { borderWidth: 2, borderStyle: item.kind === "EXTERNAL" ? "dashed" : "solid",
        backgroundColor: target === item.id ? "#fef3c7" : impact && !impact.unrelated.includes(item.id) ? "#dbeafe" : "#fff", color: "#111827" },
      ariaLabel: `${item.name}: ${notes.join(", ")}`,
    };
  });
  const edges = visible.map((edge) => ({
    id: edge.id, source: edge.consumerId, target: edge.providerId,
    markerEnd: { type: MarkerType.ArrowClosed }, label: `${edge.type} · ${relationStatus(edge)}`,
    style: { strokeDasharray: styles[relationStatus(edge)] ?? "", strokeWidth: 2 },
  }));
  const selectedEdge = snapshot.edges.find(({ id }) => id === selected);
  const selectedNode = snapshot.nodes.find(({ id }) => id === selected);
  const selectedReport = snapshot.reports.find(({ nodeId }) => nodeId === selected);
  if (!nodes.length) return <p>El grafo no tiene nodos.</p>;
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-4">
      <label>Tipo de dependencia <select className="rounded border" value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="">Todos</option>{[...new Set(snapshot.edges.map(({ type }) => type))].map((type) => <option key={type}>{type}</option>)}
      </select></label>
      <label>Resaltar impacto de <select className="rounded border" value={target} onChange={(event) => setTarget(event.target.value)}>
        <option value="">Ninguno</option>{snapshot.nodes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Alcance del grafo <select className="rounded border" value={scope} onChange={(event) => setScope(event.target.value === "EXPANDED" ? "EXPANDED" : "CONFIRMED")}>
        <option value="CONFIRMED">Confirmado</option><option value="EXPANDED">Ampliado</option>
      </select></label>
    </div>
    <div className="h-[440px] rounded-md border">
      <ReactFlow key={JSON.stringify([filter, target, scope, snapshot])} defaultNodes={nodes} defaultEdges={edges}
        nodesConnectable={false} deleteKeyCode={null} fitView
        onNodeClick={(_, node) => setSelected(node.id)} onEdgeClick={(_, edge) => setSelected(edge.id)}>
        <Controls showInteractive={false} /><MiniMap pannable zoomable /><Background />
      </ReactFlow>
    </div>
    {selectedNode && <div role="status">
      <strong>{selectedNode.name}</strong> · {selectedReport ? `Informe individual v${selectedReport.version}` : "Sin informe individual"}
      {selectedReport && <ul>{selectedReport.integrations.map(({ evidenceId, observation }) =>
        <li key={`${evidenceId}-${observation.direction}-${observation.contract.operation}-${observation.contract.path}`}>{observation.direction} · {observation.contract.operation} {observation.contract.path}</li>)}</ul>}
    </div>}
    {selectedEdge && <div role="status"><strong>{selectedEdge.type} · {relationStatus(selectedEdge)}</strong>
      <p>{selectedEdge.description}</p>
      <ul>{selectedEdge.evidence.map((ref) => <li key={ref.id}>{ref.file} · {ref.observation} · {ref.limitation}</li>)}</ul>
      {selectedEdge.evidence.length === 0 && <p>Sin evidencia estática vinculada.</p>}
    </div>}
  </div>;
}
