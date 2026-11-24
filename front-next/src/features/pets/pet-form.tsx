"use client";
import { useState, type FormEvent } from "react";
import { ApiError, isApiError } from "@/lib/api/problem";
import { toDateInput } from "@/lib/format";
import type { Pet, PetInput, Species } from "@/types/models";

/** Formulario de mascota (alta y edicion). onSubmit recibe el cuerpo ya normalizado. */
export function PetForm({ initial, submitLabel, onSubmit, onCancel }: {
  initial?: Pet; submitLabel: string; onSubmit: (b: PetInput) => Promise<void>; onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const editing = !!initial;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const opt = (k: string) => { const v = String(f.get(k) ?? "").trim(); return v || (editing ? null : undefined); };
    const body = {
      name: String(f.get("name")).trim(), species: String(f.get("species")) as Species,
      breed: opt("breed"), birthDate: opt("birthDate"), photoUrl: opt("photoUrl"),
    } as PetInput;
    setBusy(true); setError(null);
    try { await onSubmit(body); if (!editing) e.currentTarget.reset(); }
    catch (err) { setError(isApiError(err) ? err : null); } finally { setBusy(false); }
  }
  const fe = (n: string) => error?.fieldError(n);

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {error && <div className="banner error" role="alert">{error.detail}</div>}
      <div className="form-grid">
        <div className="field"><label htmlFor="name">Nombre</label><input id="name" name="name" required maxLength={120} defaultValue={initial?.name} />{fe("name") && <span className="err">{fe("name")}</span>}</div>
        <div className="field"><label htmlFor="species">Especie</label>
          <select id="species" name="species" defaultValue={initial?.species ?? "dog"}><option value="dog">Perro</option><option value="cat">Gato</option><option value="other">Otro</option></select></div>
        <div className="field"><label htmlFor="breed">Raza (opcional)</label><input id="breed" name="breed" maxLength={120} defaultValue={initial?.breed ?? ""} />{fe("breed") && <span className="err">{fe("breed")}</span>}</div>
        <div className="field"><label htmlFor="birthDate">Nacimiento (opcional)</label><input id="birthDate" name="birthDate" type="date" defaultValue={toDateInput(initial?.birthDate)} />{fe("birthDate") && <span className="err">{fe("birthDate")}</span>}</div>
        <div className="field wide"><label htmlFor="photoUrl">URL de foto (opcional)</label><input id="photoUrl" name="photoUrl" type="url" placeholder="https://" defaultValue={initial?.photoUrl ?? ""} />{fe("photoUrl") && <span className="err">{fe("photoUrl")}</span>}</div>
      </div>
      <div className="row">
        <button className="btn" disabled={busy}>{busy ? "Guardando" : submitLabel}</button>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancelar</button>}
      </div>
    </form>
  );
}
