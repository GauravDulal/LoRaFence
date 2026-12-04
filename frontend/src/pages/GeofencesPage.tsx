import { useState, type FormEvent } from "react";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { FleetMap } from "../components/FleetMap";
import { Column } from "../components/AppLayout";
import { Dialog, EmptyState, ErrorBanner, PageHeader, Spinner } from "../components/ui";
import { useLoad } from "../hooks";
import { timeAgo } from "../lib/format";
import { formatRing, parseRing } from "../lib/geo";
import type { Geofence, GeofenceInput, GeofenceValidation } from "../types";

export function GeofencesPage() {
  const { can } = useAuth();
  const fences = useLoad<Geofence[]>(() => api.geofences(), []);
  const [editing, setEditing] = useState<Geofence | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(f: Geofence) {
    if (!window.confirm(`Delete "${f.name}"? Collars using it will have no geofence until reassigned.`)) return;
    try {
      await api.deleteGeofence(f.id);
      fences.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const list = fences.data ?? [];
  return (
    <Column>
      <PageHeader
        title="Geofences"
        subtitle="Each fence has a safe inner zone and an outer boundary that must contain it with a margin."
        actions={can("operator") && <button type="button" className="btn-primary" onClick={() => setEditing("new")}>{can("admin") ? "New geofence" : "Check a geofence"}</button>}
      />
      {(error ?? fences.error) && <div className="mb-4"><ErrorBanner message={(error ?? fences.error)!} onRetry={fences.reload} /></div>}
      {fences.loading && !fences.data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState title="No geofences yet">Create one by pasting the inner-zone corners as "latitude, longitude" lines.</EmptyState>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {list.map((f) => (
            <li key={f.id} className="panel overflow-hidden">
              <FleetMap nodes={[]} fences={[f]} className="h-56" fitKey={`g${f.id}-${f.version}`} />
              <div className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="h-panel">{f.name}</h2>
                    <p className="text-[13px] text-meta">
                      v{f.version} · updated {timeAgo(f.updated_at)}
                    </p>
                  </div>
                  {can("admin") && (
                    <div className="flex gap-2">
                      <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(f)}>
                        Edit
                      </button>
                      <button type="button" className="btn-danger btn-sm" onClick={() => void remove(f)}>
                        Delete
                      </button>
                    </div>
                  )}
                </div>
                {f.description && <p className="text-sm text-soft">{f.description}</p>}
                <dl className="grid grid-cols-3 gap-3 pt-2">
                  <div>
                    <dt className="text-[13px] text-meta">Corners</dt>
                    <dd className="num font-display text-2xl font-semibold text-fg">{f.inner_ring.length}</dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-meta">Band width</dt>
                    <dd className="num font-display text-2xl font-semibold text-fg">
                      {f.margin_m.toFixed(0)}
                      <span className="ml-0.5 text-sm font-normal text-meta">m</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-meta">Measured clearance</dt>
                    <dd className="num font-display text-2xl font-semibold text-safe">
                      {f.clearance_m.toFixed(1)}
                      <span className="ml-0.5 text-sm font-normal text-meta">m</span>
                    </dd>
                  </div>
                </dl>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <GeofenceDialog
          fence={editing === "new" ? null : editing}
          canSave={can("admin")}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            fences.reload();
          }}
        />
      )}
    </Column>
  );
}

function GeofenceDialog({ fence, canSave, onClose, onSaved }: { fence: Geofence | null; canSave: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(fence?.name ?? "");
  const [description, setDescription] = useState(fence?.description ?? "");
  const [inner, setInner] = useState(fence ? formatRing(fence.inner_ring) : "");
  const [margin, setMargin] = useState(fence?.margin_m ?? 20);
  const [check, setCheck] = useState<GeofenceValidation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function body(): GeofenceInput {
    // The outer ring is always derived server-side from the margin, so it always contains the inner ring (AUDIT C2).
    return { name: name.trim() || "Untitled", description, inner_ring: parseRing(inner), outer_ring: null, margin_m: margin };
  }

  async function run(action: "validate" | "save", e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const b = body();
      if (action === "validate") setCheck(await api.validateGeofence(b));
      else {
        await (fence ? api.updateGeofence(fence.id, b) : api.createGeofence(b));
        onSaved();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const preview: Geofence[] =
    check?.valid && check.outer_ring
      ? (() => {
          try {
            return [{ id: -1, name, description, inner_ring: parseRing(inner), outer_ring: check.outer_ring, margin_m: margin, version: 0, updated_at: "", clearance_m: check.clearance_m ?? 0 }];
          } catch {
            return [];
          }
        })()
      : [];

  return (
    <Dialog open title={fence ? `Edit ${fence.name}` : "New geofence"} onClose={onClose}>
      <form onSubmit={(e) => void run("save", e)} className="space-y-3">
        {error && <ErrorBanner message={error} />}
        <label className="block">
          <span className="field-label">Name</span>
          <input className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="field-label">Description</span>
          <input className="input" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="block">
          <span className="field-label">Safe-zone corners (one "latitude, longitude" per line)</span>
          <textarea
            className="input h-32 py-2 font-mono text-[13px]"
            required
            value={inner}
            onChange={(e) => {
              setInner(e.target.value);
              setCheck(null);
            }}
            placeholder={"27.688771, 85.328188\n27.688981, 85.327117\n27.689651, 85.327594"}
          />
        </label>
        <label className="block">
          <span className="field-label">Warning band width (metres)</span>
          <input
            type="number"
            className="input"
            min={5}
            max={2000}
            step={1}
            value={margin}
            onChange={(e) => {
              setMargin(Number(e.target.value));
              setCheck(null);
            }}
          />
          <span className="mt-1 block text-[13px] text-meta">Keep it well above GPS error (typically 5–10 m). 20 m or more is recommended.</span>
        </label>
        {check && (
          <div className={`rounded-lg px-3 py-2 text-sm text-fg ${check.valid ? "bg-safe/12" : "bg-breach/12"}`} role="status">
            {check.valid ? `Valid. Outer boundary is at least ${check.clearance_m?.toFixed(1)} m from the safe zone everywhere.` : check.errors.join(" ")}
          </div>
        )}
        {preview.length > 0 && <FleetMap nodes={[]} fences={preview} className="h-48 overflow-hidden rounded-lg" fitKey="preview" />}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => void run("validate")}>
            Check
          </button>
          {canSave && (
            <button type="submit" className="btn-primary" disabled={busy}>
              {fence ? "Save new version" : "Create"}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
