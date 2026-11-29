"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { createPlanExport, normalizeAppBackup } from "../lib/storage";
import { calculatePlanComparisonTotals } from "../lib/calculations";
import { modelProfiles } from "../app/planner-data";
import { confirmUserAction, isTauriDesktop, openExternalUrl, pickTextDocument, saveJsonDocument } from "../lib/platform";
import { useToolkit } from "./toolkit-provider";

const navigation = [
  { href: "/", en: "Dashboard", cs: "Přehled" },
  { href: "/planner", en: "Planner", cs: "Plánovač" },
  { href: "/compare", en: "Compare", cs: "Porovnání" },
  { href: "/catalog/gpus", en: "GPUs", cs: "GPU" },
  { href: "/catalog/models", en: "Models", cs: "Modely" },
  { href: "/tools/system", en: "System", cs: "Systém" },
  { href: "/tools/deploy", en: "Deploy", cs: "Nasazení" },
  { href: "/resources", en: "Resources", cs: "Zdroje" },
] as const;

const copy = {
  en: {
    nav: "Toolkit navigation",
    menu: "Open navigation",
    saved: "All changes saved",
    loading: "Loading workspace",
    unavailable: "Storage unavailable",
    switchLocale: "Přepnout do češtiny",
    plans: "Plans",
    planLibrary: "Plan library",
    close: "Close",
    noPlans: "No named plans yet. Save the current draft to start your library.",
    saveDraft: "Save draft",
    data: "Data",
    exportPlan: "Export current plan",
    importPlan: "Import plan",
    exportBackup: "Export full backup",
    restoreBackup: "Restore full backup",
    load: "Load",
    duplicate: "Duplicate",
    compare: "Compare",
    export: "Export",
    rename: "Rename",
    renamePrompt: "Plan name",
    delete: "Delete",
    updated: "Updated",
    importInvalid: "The selected file is not a supported plan.",
    backupInvalid: "The selected file is not a complete valid backup. Nothing was changed.",
    backupWriteFailed: "The backup could not be saved. Your workspace is unchanged. Free some browser or app storage and try again.",
    restoreConfirm: "Replace this workspace, all named plans, preferences, and favorites with the validated backup?",
    deleteConfirm: "Delete this named plan?",
    workspace: "LOCAL WORKSPACE",
  },
  cs: {
    nav: "Navigace nástrojů",
    menu: "Otevřít navigaci",
    saved: "Všechny změny uloženy",
    loading: "Načítám pracovní prostor",
    unavailable: "Úložiště není dostupné",
    switchLocale: "Switch to English",
    plans: "Plány",
    planLibrary: "Knihovna plánů",
    close: "Zavřít",
    noPlans: "Zatím nejsou pojmenované plány. Uložte aktuální koncept.",
    saveDraft: "Uložit koncept",
    data: "Data",
    exportPlan: "Exportovat aktuální plán",
    importPlan: "Importovat plán",
    exportBackup: "Exportovat úplnou zálohu",
    restoreBackup: "Obnovit úplnou zálohu",
    load: "Načíst",
    duplicate: "Duplikovat",
    compare: "Porovnat",
    export: "Exportovat",
    rename: "Přejmenovat",
    renamePrompt: "Název plánu",
    delete: "Smazat",
    updated: "Aktualizováno",
    importInvalid: "Vybraný soubor není podporovaný plán.",
    backupInvalid: "Vybraný soubor není úplná platná záloha. Nic se nezměnilo.",
    backupWriteFailed: "Zálohu se nepodařilo uložit. Pracovní prostor zůstal beze změny. Uvolněte místo v úložišti prohlížeče nebo aplikace a zkuste to znovu.",
    restoreConfirm: "Nahradit pracovní prostor, pojmenované plány, předvolby a oblíbené položky ověřenou zálohou?",
    deleteConfirm: "Smazat tento pojmenovaný plán?",
    workspace: "MÍSTNÍ PRACOVNÍ PROSTOR",
  },
};

function isActiveRoute(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const {
    locale, setLocale, hydrated, storageStatus, savedPlans, saveCurrentAsPlan, loadSavedPlan,
    duplicateSavedPlan, renameSavedPlan, deleteSavedPlan, preferences, updatePreferences, exportCurrentPlan,
    importPlanText, exportBackup, restoreBackup,
  } = useToolkit();
  const t = copy[locale];
  const [mobileOpen, setMobileOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setMobileOpen(false);
    setPlansOpen(false);
    setDataOpen(false);
  }, [pathname]);

  const showNotice = (value: string) => {
    setNotice(value);
    window.setTimeout(() => setNotice(""), 3500);
  };

  const chooseImport = async (mode: "plan" | "backup") => {
    setDataOpen(false);
    let text: string | null;
    try { text = await pickTextDocument({ extensions: ["json"], maxBytes: 5_000_000 }); }
    catch { showNotice(mode === "plan" ? t.importInvalid : t.backupInvalid); return; }
    if (!text) return;
    if (mode === "plan") {
      if (!importPlanText(text)) showNotice(t.importInvalid);
      return;
    }
    // Validate the entire payload before asking permission to replace local data.
    let payload: unknown;
    try { payload = JSON.parse(text); } catch { payload = null; }
    const backup = normalizeAppBackup(payload);
    if (!backup) {
      showNotice(t.backupInvalid);
      return;
    }
    if (await confirmUserAction(t.restoreConfirm)) {
      if (!restoreBackup(backup)) showNotice(t.backupWriteFailed);
    }
  };

  const confirmDeletePlan = async (id: string) => {
    if (await confirmUserAction(t.deleteConfirm)) deleteSavedPlan(id);
  };

  const addToComparison = (id: string) => {
    if (preferences.comparePlanIds.includes(id)) return;
    updatePreferences({ comparePlanIds: [...preferences.comparePlanIds, id].slice(-4) });
  };

  return (
    <div className="appShell" onClickCapture={event => {
      if (!isTauriDesktop()) return;
      const anchor = (event.target as Element).closest("a[target='_blank']") as HTMLAnchorElement | null;
      if (!anchor) return;
      event.preventDefault();
      void openExternalUrl(anchor.href);
    }}>
      <header className="appHeader">
        <Link className="appBrand" href="/" aria-label="AI Homelab Toolkit">
          <span className="brandMark">AI</span><span>AI Homelab <b>Toolkit</b></span>
        </Link>
        <nav className={mobileOpen ? "appNav open" : "appNav"} aria-label={t.nav}>
          {navigation.map(item => (
            <Link key={item.href} href={item.href} aria-current={isActiveRoute(pathname, item.href) ? "page" : undefined}>
              {item[locale]}
            </Link>
          ))}
        </nav>
        <div className="appHeaderActions">
          <span className={`autoSaveBadge ${storageStatus}`} aria-live="polite"><i />{
            storageStatus === "loading" ? t.loading : storageStatus === "saved" ? t.saved : t.unavailable
          }</span>
          <button className="languageButton" type="button" disabled={!hydrated} onClick={() => setLocale(locale === "en" ? "cs" : "en")} title={t.switchLocale}>{locale === "en" ? "CS" : "EN"}</button>
          <div className="headerMenu">
            <button className="secondary compactButton" type="button" disabled={!hydrated} onClick={() => setDataOpen(value => !value)} aria-expanded={dataOpen}>{t.data}</button>
            {dataOpen && <div className="headerPopover">
              <button type="button" onClick={() => { void saveJsonDocument("ai-homelab-plan-v2.json", exportCurrentPlan()); setDataOpen(false); }}>{t.exportPlan}</button>
              <button type="button" onClick={() => void chooseImport("plan")}>{t.importPlan}</button>
              <button type="button" onClick={() => { void saveJsonDocument("ai-homelab-backup.json", exportBackup()); setDataOpen(false); }}>{t.exportBackup}</button>
              <button type="button" onClick={() => void chooseImport("backup")}>{t.restoreBackup}</button>
            </div>}
          </div>
          <button className="secondary compactButton plansButton" type="button" disabled={!hydrated} onClick={() => setPlansOpen(true)}>{t.plans}<b>{savedPlans.length}</b></button>
          <button className="mobileNavButton" type="button" disabled={!hydrated} onClick={() => setMobileOpen(value => !value)} aria-label={t.menu} aria-expanded={mobileOpen}>☰</button>
        </div>
      </header>

      <div className="appContent" inert={!hydrated} aria-busy={!hydrated}>{children}</div>

      {plansOpen && <div className="planOverlay shellOverlay" onMouseDown={event => event.target === event.currentTarget && setPlansOpen(false)}>
        <aside className="planDrawer" role="dialog" aria-modal="true" aria-labelledby="shared-plan-library-title">
          <div className="planDrawerHead"><div><span>{t.workspace}</span><h2 id="shared-plan-library-title">{t.planLibrary}</h2></div><button className="planClose" type="button" onClick={() => setPlansOpen(false)} aria-label={t.close}>×</button></div>
          <button className="primary newPlanButton" type="button" onClick={() => saveCurrentAsPlan()}>+ {t.saveDraft}</button>
          <div className="planList">
            {savedPlans.map(saved => {
              const model = modelProfiles.find(item => item.id === saved.plan.modelId);
              return <article className="planItem" key={saved.id}>
                <div className="planItemTop"><b>{saved.name}</b></div>
                <p>{model?.name ?? saved.plan.modelId} · {saved.plan.selected.length} GPU</p>
                <time dateTime={saved.updatedAt}>{t.updated} {new Intl.DateTimeFormat(locale === "cs" ? "cs-CZ" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(saved.updatedAt))}</time>
                <div className="planItemActions wrapActions">
                  <button className="secondary" type="button" onClick={() => { loadSavedPlan(saved.id); setPlansOpen(false); }}>{t.load}</button>
                  <button className="secondary" type="button" onClick={() => duplicateSavedPlan(saved.id)}>{t.duplicate}</button>
                  <button className="secondary" type="button" onClick={() => { const name = window.prompt(t.renamePrompt, saved.name); if (name !== null) renameSavedPlan(saved.id, name); }}>{t.rename}</button>
                  <Link className="secondary linkButton" href="/compare" onClick={() => addToComparison(saved.id)}>{t.compare}</Link>
                  <button className="secondary" type="button" onClick={() => void saveJsonDocument(`${saved.name.replace(/[^A-Za-z0-9_-]+/g, "-") || "plan"}.json`, createPlanExport(saved.plan, calculatePlanComparisonTotals(saved.plan)))}>{t.export}</button>
                  <button className="deletePlanButton" type="button" onClick={() => void confirmDeletePlan(saved.id)}>{t.delete}</button>
                </div>
              </article>;
            })}
            {savedPlans.length === 0 && <div className="emptyPlanList">{t.noPlans}</div>}
          </div>
        </aside>
      </div>}
      {notice && <div className="toast error" role="status">! {notice}</div>}
    </div>
  );
}
