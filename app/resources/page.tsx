"use client";

import { useMemo } from "react";
import { useToolkit } from "../../components/toolkit-provider";
import styles from "./resources.module.css";
import {
  resourceCategories,
  resources,
  type ResourceCategoryId,
  type ResourceKind,
  type ResourceLocale,
  type ResourcePlatform,
  type ResourceVendor,
} from "./resource-data";

type CategoryFilter = "all" | ResourceCategoryId;
type PlatformFilter = "all" | ResourcePlatform;
type VendorFilter = "all" | ResourceVendor;

const localeStorageKey = "ai-homelab-locale";
const favoritesStorageKey = "ai-homelab-resource-favorites-v1";
const preferencesStorageKey = "ai-homelab-resource-preferences-v1";
const resourceIds = new Set(resources.map(resource => resource.id));
const categoryIds = new Set(resourceCategories.map(category => category.id));
const platforms: ResourcePlatform[] = ["Web", "Linux", "Windows", "macOS"];
const vendors: ResourceVendor[] = ["Vendor neutral", "NVIDIA", "AMD", "Intel", "Apple", "CPU"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const copy = {
  en: {
    back: "AI Homelab Planner",
    navigation: "Resources navigation",
    switchLanguage: "Přepnout do češtiny",
    eyebrow: "CURATED DIRECTORY",
    title: "Build a better local-AI stack.",
    description: "Official tools and primary documentation for choosing models, checking compatibility, measuring a system, and operating a private AI homelab.",
    sourceNote: "Links were verified on September 3, 2026. Hardware and software support changes frequently; confirm it at the linked source before purchasing or deploying.",
    search: "Search resources",
    searchPlaceholder: "Search by app, owner, feature, or tag…",
    category: "Category",
    platform: "Platform",
    vendor: "Vendor",
    sourceType: "Source type",
    allSources: "All sources",
    allCategories: "All categories",
    allPlatforms: "All platforms",
    allVendors: "All vendors",
    favoritesOnly: "Favorites only",
    clearFilters: "Clear filters",
    result: "resource",
    results: "resources",
    favorite: "Add to favorites",
    unfavorite: "Remove from favorites",
    official: "Official source",
    community: "Community source",
    owner: "Owner",
    verified: "Verified",
    open: "Open resource",
    noResults: "No resources match these filters.",
    noResultsHelp: "Try a broader search or clear one of the filters.",
    favoritesLocal: "Favorites stay in this browser.",
    storageUnavailable: "Browser storage is unavailable, so favorites cannot be saved.",
    kinds: {
      application: "Application",
      runtime: "Runtime",
      catalog: "Catalog",
      format: "Format",
      guide: "Guide",
      compatibility: "Compatibility",
      benchmark: "Benchmark",
      monitoring: "Monitoring",
      deployment: "Deployment",
      networking: "Networking",
    } satisfies Record<ResourceKind, string>,
  },
  cs: {
    back: "AI Homelab Planner",
    navigation: "Navigace zdrojů",
    switchLanguage: "Switch to English",
    eyebrow: "KURÁTOROVANÝ ADRESÁŘ",
    title: "Sestavte lepší lokální AI stack.",
    description: "Oficiální nástroje a primární dokumentace pro výběr modelů, kontrolu kompatibility, měření systému a provoz soukromého AI homelabu.",
    sourceNote: "Odkazy byly ověřeny 3. září 2026. Podpora hardwaru a softwaru se často mění; před nákupem nebo nasazením ji ověřte v odkazovaném zdroji.",
    search: "Hledat zdroje",
    searchPlaceholder: "Hledat podle aplikace, vlastníka, funkce nebo tagu…",
    category: "Kategorie",
    platform: "Platforma",
    vendor: "Výrobce",
    sourceType: "Typ zdroje",
    allSources: "Všechny zdroje",
    allCategories: "Všechny kategorie",
    allPlatforms: "Všechny platformy",
    allVendors: "Všichni výrobci",
    favoritesOnly: "Pouze oblíbené",
    clearFilters: "Vymazat filtry",
    result: "zdroj",
    results: "zdrojů",
    favorite: "Přidat do oblíbených",
    unfavorite: "Odebrat z oblíbených",
    official: "Oficiální zdroj",
    community: "Komunitní zdroj",
    owner: "Vlastník",
    verified: "Ověřeno",
    open: "Otevřít zdroj",
    noResults: "Těmto filtrům neodpovídají žádné zdroje.",
    noResultsHelp: "Zkuste obecnější hledání nebo některý filtr zrušte.",
    favoritesLocal: "Oblíbené položky zůstávají v tomto prohlížeči.",
    storageUnavailable: "Úložiště prohlížeče není dostupné, proto oblíbené položky nelze uložit.",
    kinds: {
      application: "Aplikace",
      runtime: "Runtime",
      catalog: "Katalog",
      format: "Formát",
      guide: "Průvodce",
      compatibility: "Kompatibilita",
      benchmark: "Benchmark",
      monitoring: "Monitoring",
      deployment: "Nasazení",
      networking: "Síť",
    } satisfies Record<ResourceKind, string>,
  },
} satisfies Record<ResourceLocale, Record<string, unknown>>;

function normalizeSearch(value: string) {
  return value.trim().toLocaleLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

function formatVerifiedDate(locale: ResourceLocale, value: string) {
  return new Intl.DateTimeFormat(locale === "cs" ? "cs-CZ" : "en-GB", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

export default function ResourcesPage() {
  const { locale, preferences, updatePreferences, storageStatus } = useToolkit();
  const filters = preferences.resourceFilters;
  const query = filters.query;
  const category = filters.category as CategoryFilter;
  const platform = filters.platform as PlatformFilter;
  const vendor = filters.vendor as VendorFilter;
  const sourceType = filters.sourceType;
  const favoritesOnly = filters.favoritesOnly;
  const favoriteIds = useMemo(() => new Set(preferences.favoriteResourceIds), [preferences.favoriteResourceIds]);
  const storageUnavailable = storageStatus === "unavailable";
  const updateFilters = (patch: Partial<typeof filters>) => updatePreferences({ resourceFilters: { ...filters, ...patch } });
  const setQuery = (query: string) => updateFilters({ query });
  const setCategory = (category: CategoryFilter) => updateFilters({ category });
  const setPlatform = (platform: PlatformFilter) => updateFilters({ platform });
  const setVendor = (vendor: VendorFilter) => updateFilters({ vendor });
  const setFavoritesOnly = (favoritesOnly: boolean) => updateFilters({ favoritesOnly });
  const t = copy[locale];

  const filteredResources = useMemo(() => {
    const normalizedQuery = normalizeSearch(query);
    return resources.filter(resource => {
      if (category !== "all" && resource.category !== category) return false;
      if (platform !== "all" && !resource.platforms.includes(platform)) return false;
      if (vendor !== "all" && !resource.vendors.includes(vendor)) return false;
      if (sourceType !== "all" && resource.status !== sourceType) return false;
      if (favoritesOnly && !favoriteIds.has(resource.id)) return false;
      if (!normalizedQuery) return true;

      const categoryLabel = resourceCategories.find(item => item.id === resource.category)?.label[locale] ?? "";
      const searchable = normalizeSearch([
        resource.title,
        resource.owner,
        resource.description[locale],
        categoryLabel,
        t.kinds[resource.kind],
        ...resource.tags,
        ...resource.platforms,
        ...resource.vendors,
      ].join(" "));
      return searchable.includes(normalizedQuery);
    });
  }, [category, favoriteIds, favoritesOnly, locale, platform, query, sourceType, t.kinds, vendor]);

  const hasFilters = query.trim() !== "" || category !== "all" || platform !== "all" || vendor !== "all" || sourceType !== "all" || favoritesOnly;

  const toggleFavorite = (id: string) => {
    const next = new Set(favoriteIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    updatePreferences({ favoriteResourceIds: [...next] });
  };

  const clearFilters = () => {
    updateFilters({ query: "", category: "all", platform: "all", vendor: "all", sourceType: "all", favoritesOnly: false });
  };

  return (
    <main className={styles.page}>
      <div className={styles.content}>
        <section className={styles.hero}>
          <div>
            <span className={styles.eyebrow}>{t.eyebrow}</span>
            <h1>{t.title}</h1>
            <p>{t.description}</p>
          </div>
          <div className={styles.directoryStat} aria-label={`${resources.length} ${t.results}`}>
            <strong>{resources.length}</strong>
            <span>{t.results}</span>
            <small>{resourceCategories.length} {locale === "cs" ? "kategorií" : "categories"}</small>
          </div>
        </section>

        <p className={styles.sourceNote}>{t.sourceNote}</p>

        <section className={styles.filters} aria-label={locale === "cs" ? "Filtry zdrojů" : "Resource filters"}>
          <label className={styles.searchField}>
            <span>{t.search}</span>
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t.searchPlaceholder} />
          </label>
          <label>
            <span>{t.category}</span>
            <select value={category} onChange={event => setCategory(event.target.value as CategoryFilter)}>
              <option value="all">{t.allCategories}</option>
              {resourceCategories.map(item => <option key={item.id} value={item.id}>{item.label[locale]}</option>)}
            </select>
          </label>
          <label>
            <span>{t.platform}</span>
            <select value={platform} onChange={event => setPlatform(event.target.value as PlatformFilter)}>
              <option value="all">{t.allPlatforms}</option>
              {platforms.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>
            <span>{t.vendor}</span>
            <select value={vendor} onChange={event => setVendor(event.target.value as VendorFilter)}>
              <option value="all">{t.allVendors}</option>
              {vendors.map(item => <option key={item} value={item}>{item === "Vendor neutral" && locale === "cs" ? "Nezávislé na výrobci" : item}</option>)}
            </select>
          </label>
          <label>
            <span>{t.sourceType}</span>
            <select value={sourceType} onChange={event => updateFilters({ sourceType: event.target.value as typeof sourceType })}>
              <option value="all">{t.allSources}</option>
              <option value="official">{t.official}</option>
              <option value="community">{t.community}</option>
            </select>
          </label>
          <label className={styles.favoriteFilter}>
            <input type="checkbox" checked={favoritesOnly} onChange={event => setFavoritesOnly(event.target.checked)} />
            <span aria-hidden="true">★</span>
            {t.favoritesOnly}
          </label>
        </section>

        <div className={styles.resultBar}>
          <span aria-live="polite"><strong>{filteredResources.length}</strong> {filteredResources.length === 1 ? t.result : t.results}</span>
          <span>{favoriteIds.size} ★ · {t.favoritesLocal}</span>
          {hasFilters && <button type="button" onClick={clearFilters}>{t.clearFilters}</button>}
        </div>

        {storageUnavailable && <p className={styles.storageWarning} role="status">{t.storageUnavailable}</p>}

        {filteredResources.length > 0 ? (
          <section className={styles.grid} aria-label={locale === "cs" ? "Seznam zdrojů" : "Resource list"}>
            {filteredResources.map(resource => {
              const categoryMeta = resourceCategories.find(item => item.id === resource.category);
              const isFavorite = favoriteIds.has(resource.id);
              return (
                <article className={`${styles.card} ${resource.featured ? styles.featured : ""}`} key={resource.id}>
                  <div className={styles.cardTop}>
                    <div className={styles.badges}>
                      <span>{categoryMeta?.label[locale]}</span>
                      <span>{t.kinds[resource.kind]}</span>
                    </div>
                    <button
                      className={`${styles.favoriteButton} ${isFavorite ? styles.favoriteActive : ""}`}
                      type="button"
                      onClick={() => toggleFavorite(resource.id)}
                      aria-pressed={isFavorite}
                      aria-label={`${isFavorite ? t.unfavorite : t.favorite}: ${resource.title}`}
                      title={isFavorite ? t.unfavorite : t.favorite}
                    >
                      {isFavorite ? "★" : "☆"}
                    </button>
                  </div>

                  <h2>
                    <a href={resource.url} target="_blank" rel="noopener noreferrer">
                      {resource.title}<span aria-hidden="true">↗</span>
                    </a>
                  </h2>
                  <p>{resource.description[locale]}</p>

                  <div className={styles.tags} aria-label={locale === "cs" ? "Tagy" : "Tags"}>
                    {resource.tags.slice(0, 4).map(tag => <span key={tag}>{tag}</span>)}
                  </div>

                  <dl className={styles.metadata}>
                    <div>
                      <dt>{t.owner}</dt>
                      <dd>{resource.owner}</dd>
                    </div>
                    <div>
                      <dt>{t.verified}</dt>
                      <dd>{formatVerifiedDate(locale, resource.lastVerifiedAt)}</dd>
                    </div>
                    <div>
                      <dt>{t.platform}</dt>
                      <dd title={resource.platforms.join(", ")}>{resource.platforms.join(", ")}</dd>
                    </div>
                    <div>
                      <dt>{t.vendor}</dt>
                      <dd title={resource.vendors.join(", ")}>
                        {resource.vendors.map(item => item === "Vendor neutral" && locale === "cs" ? "Nezávislé" : item).join(", ")}
                      </dd>
                    </div>
                  </dl>

                  <div className={styles.cardFooter}>
                    <span className={styles.official}><i />{resource.status === "official" ? t.official : t.community}</span>
                    <a href={resource.url} target="_blank" rel="noopener noreferrer" aria-label={`${t.open}: ${resource.title}`}>
                      {t.open}<span aria-hidden="true">↗</span>
                    </a>
                  </div>
                </article>
              );
            })}
          </section>
        ) : (
          <section className={styles.emptyState}>
            <span aria-hidden="true">⌕</span>
            <h2>{t.noResults}</h2>
            <p>{t.noResultsHelp}</p>
            <button type="button" onClick={clearFilters}>{t.clearFilters}</button>
          </section>
        )}
      </div>
    </main>
  );
}
