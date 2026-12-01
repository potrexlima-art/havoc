import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, Save, UserCheck } from 'lucide-react';
import type { SurveyorProfile } from '../types/models';

export const EMPTY_SURVEYOR_PROFILE: SurveyorProfile = {
  fullName: '',
  title: 'Topógrafo',
  registryNumber: '',
  artTrtNumber: '',
  company: '',
  fieldTeam: '',
  equipment: 'GNSS RTK / Mira Satélite',
  signatureDataUrl: undefined,
};

interface SurveyorProfileTabProps {
  initialProfile?: SurveyorProfile;
  sunlightMode: boolean;
  onSaveProfile: (profile: SurveyorProfile, saveAsDefault: boolean) => Promise<void>;
}

const TITLE_PRESETS = [
  'Topógrafo',
  'Engenheiro Civil',
  'Engenheiro Eletricista',
  'Técnico em Agrimensura',
  'Técnico em Eletrotécnica',
];

const EQUIPMENT_PRESETS = [
  'GNSS RTK',
  'Estação Total',
  'Drone / Aerofotogrametria',
  'GPS / Satélite Manual',
  'GNSS RTK + Estação Total',
];

export const SurveyorProfileTab: React.FC<SurveyorProfileTabProps> = ({
  initialProfile,
  sunlightMode,
  onSaveProfile,
}) => {
  const [profile, setProfile] = useState<SurveyorProfile>(() => ({
    ...EMPTY_SURVEYOR_PROFILE,
    ...initialProfile,
  }));
  const [savedFeedback, setSavedFeedback] = useState('');
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (profile.signatureDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = profile.signatureDataUrl;
    }
  }, [profile.signatureDataUrl]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const { x, y } = getCanvasPoint(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    setProfile((p) => ({ ...p, signatureDataUrl: dataUrl }));
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    }
    setProfile((p) => ({ ...p, signatureDataUrl: undefined }));
  };

  const handleSave = async (saveAsDefault: boolean) => {
    setSaving(true);
    try {
      await onSaveProfile(profile, saveAsDefault);
      setSavedFeedback(
        saveAsDefault
          ? 'Perfil salvo no serviço ativo e como Padrão do App!'
          : 'Dados do Topógrafo salvos neste serviço!',
      );
      setTimeout(() => setSavedFeedback(''), 3200);
    } finally {
      setSaving(false);
    }
  };

  const inputBg = sunlightMode
    ? 'bg-slate-50 border-slate-300 text-slate-900'
    : 'bg-slate-950 border-slate-700 text-slate-100';

  return (
    <div className="space-y-3 text-xs">
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 flex items-center gap-2">
        <UserCheck className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="text-[11px]">
          Estes dados e a assinatura são vinculados automaticamente às Notas Técnicas, Carimbos CEMIG, PDF, XLSX e DXF deste serviço.
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="text-[11px] font-semibold opacity-75">
            Nome Completo do Topógrafo
          </label>
          <input
            type="text"
            value={profile.fullName}
            onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
            placeholder="Ex: Carlos Eduardo Silva"
            className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold opacity-75">
            Formação / Título Profissional
          </label>
          <select
            value={
              TITLE_PRESETS.includes(profile.title) ? profile.title : '__CUSTOM__'
            }
            onChange={(e) => {
              if (e.target.value !== '__CUSTOM__') {
                setProfile({ ...profile, title: e.target.value });
              }
            }}
            className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
          >
            {TITLE_PRESETS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
            <option value="__CUSTOM__">Outro (digitar abaixo)</option>
          </select>
          {!TITLE_PRESETS.includes(profile.title) && (
            <input
              type="text"
              value={profile.title}
              onChange={(e) => setProfile({ ...profile, title: e.target.value })}
              placeholder="Título profissional..."
              className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 ${inputBg}`}
            />
          )}
        </div>

        <div>
          <label className="text-[11px] font-semibold opacity-75">
            Registro Profissional (CREA / CFT)
          </label>
          <input
            type="text"
            value={profile.registryNumber}
            onChange={(e) =>
              setProfile({ ...profile, registryNumber: e.target.value })
            }
            placeholder="Ex: CREA-MG 123456/D ou CFT 98765"
            className={`mt-1 w-full rounded-lg border px-2.5 py-2 font-mono ${inputBg}`}
          />
        </div>

        <div>
          <label className="text-[11px] font-semibold opacity-75">
            Nº da ART / TRT (Vinculada ao Serviço)
          </label>
          <input
            type="text"
            value={profile.artTrtNumber}
            onChange={(e) =>
              setProfile({ ...profile, artTrtNumber: e.target.value })
            }
            placeholder="Ex: ART MG20260012345"
            className={`mt-1 w-full rounded-lg border px-2.5 py-2 font-mono ${inputBg}`}
          />
        </div>

        <div>
          <label className="text-[11px] font-semibold opacity-75">
            Empresa / Prestadora
          </label>
          <input
            type="text"
            value={profile.company}
            onChange={(e) => setProfile({ ...profile, company: e.target.value })}
            placeholder="Nome da empresa"
            className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
          />
        </div>

        <div>
          <label className="text-[11px] font-semibold opacity-75">
            Equipe / Auxiliar de Campo
          </label>
          <input
            type="text"
            value={profile.fieldTeam}
            onChange={(e) =>
              setProfile({ ...profile, fieldTeam: e.target.value })
            }
            placeholder="Ex: Equipe Alfa — João / Marcos"
            className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
          />
        </div>
      </div>

      <div>
        <label className="text-[11px] font-semibold opacity-75">
          Equipamento Utilizado no Levantamento
        </label>
        <div className="flex flex-wrap gap-1.5 mt-1 mb-1.5">
          {EQUIPMENT_PRESETS.map((eq) => (
            <button
              key={eq}
              type="button"
              onClick={() => setProfile({ ...profile, equipment: eq })}
              className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                profile.equipment === eq
                  ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                  : 'border-slate-700 opacity-75'
              }`}
            >
              {eq}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={profile.equipment}
          onChange={(e) => setProfile({ ...profile, equipment: e.target.value })}
          placeholder="Descreva o equipamento..."
          className={`w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
        />
      </div>

      {/* Touch Signature Canvas */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold flex items-center gap-1 text-amber-400">
            <PenTool className="w-3.5 h-3.5" />
            Assinatura Digital (Desenhe com o dedo na tela)
          </label>
          <button
            type="button"
            onClick={clearSignature}
            className="px-2 py-1 rounded-lg border border-slate-600 text-[10px] font-bold flex items-center gap-1"
          >
            <Eraser className="w-3 h-3" />
            Limpar Assinatura
          </button>
        </div>
        <canvas
          ref={canvasRef}
          width={520}
          height={140}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-28 rounded-xl border-2 border-dashed border-slate-500 bg-white touch-none cursor-crosshair"
        />
      </div>

      {savedFeedback && (
        <div className="px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-bold flex items-center gap-1.5">
          <Check className="w-4 h-4" />
          {savedFeedback}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSave(false)}
          className="px-3.5 py-2 rounded-xl border border-amber-500/50 text-amber-300 font-bold flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" />
          Salvar no Serviço Ativo
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSave(true)}
          className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center gap-1.5 shadow"
        >
          <Check className="w-4 h-4" />
          Salvar como Perfil Padrão
        </button>
      </div>
    </div>
  );
};
