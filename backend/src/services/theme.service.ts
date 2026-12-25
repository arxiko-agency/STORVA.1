import { Types } from 'mongoose';
import { IStoreTheme, StoreThemeModel, SubscriptionModel, TenantModel, ThemePresetId } from '../models';
import { AppError } from '../utils/AppError';
import { requireTenantContext } from '../utils/tenantContext';
import { effectivePlanFromSubscription } from '../utils/plans';
import { THEME_PRESETS } from '../utils/themePresets';

export interface UpdateThemeInput {
  presetId?: ThemePresetId;
  logoUrl?: string | null;
  banner?: Partial<IStoreTheme['banner']>;
  colors?: Partial<IStoreTheme['colors']>;
  typography?: Partial<IStoreTheme['typography']>;
  layout?: Partial<IStoreTheme['layout']>;
  announcementBar?: Partial<IStoreTheme['announcementBar']>;
}

export function buildDefaultTheme(tenantId: string) {
  const preset = THEME_PRESETS[0]!;
  return {
    tenantId,
    presetId: preset.id,
    logoUrl: null as string | null,
    banner: {
      showBanner: true,
      title: 'Welcome to our store',
      subtitle: 'Curated products crafted with care.',
      ctaLabel: 'Shop Collection',
      imageUrl: null as string | null,
    },
    colors: { ...preset.colors },
    typography: { ...preset.typography },
    layout: {
      ...preset.layout,
      showSearch: true,
      showCategoryFilter: true,
    },
    announcementBar: {
      enabled: false,
      text: '',
    },
    isPublished: true,
    publishedAt: null as Date | null,
  };
}

export async function getOrCreateStoreTheme(): Promise<IStoreTheme> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);

  let theme = await StoreThemeModel.findOne({ tenantId: tenantObjectId });
  if (!theme) {
    theme = await StoreThemeModel.create(buildDefaultTheme(tenantId));
  }
  return theme;
}

function snapshot(theme: IStoreTheme): Record<string, unknown> {
  const { presetId, logoUrl, banner, colors, typography, layout, announcementBar } = JSON.parse(JSON.stringify(theme)) as IStoreTheme;
  return { presetId, logoUrl, banner, colors, typography, layout, announcementBar };
}

/** The theme shoppers see: the published snapshot, never the draft. */
export function liveTheme(theme: IStoreTheme) {
  const { published, ...draft } = theme.toJSON() as unknown as Record<string, unknown>;
  return { ...draft, ...(published as object | undefined) } as unknown as IStoreTheme;
}

/** Throws 403 PLAN_REQUIRED when the store owner's current plan does not include the template. */
async function assertPlanAllows(presetId: ThemePresetId): Promise<void> {
  const preset = THEME_PRESETS.find((p) => p.id === presetId);
  const tier = preset?.tier ?? 'FREE';
  if (tier === 'FREE') return;
  const { tenantId } = requireTenantContext();
  const tenant = await TenantModel.findById(tenantId).select('ownerId').lean();
  const sub = tenant?.ownerId ? await SubscriptionModel.findOne({ ownerId: tenant.ownerId }).lean() : null;
  const plan = effectivePlanFromSubscription(sub);
  const paidFor = plan === 'pro' || plan === 'enterprise';
  if (paidFor || (tier === 'GROWTH' && plan === 'growth')) return;
  throw new AppError(
    `This template requires the ${tier} plan. Please upgrade your subscription to use "${preset?.name ?? presetId}".`,
    403,
    'PLAN_REQUIRED',
  );
}

export async function updateStoreTheme(input: UpdateThemeInput): Promise<IStoreTheme> {
  const theme = await getOrCreateStoreTheme();

  // Freeze what is live before the first draft edit (covers existing stores).
  if (theme.isPublished && !theme.published) theme.published = snapshot(theme);

  if (input.presetId !== undefined && input.presetId !== theme.presetId) {
    await assertPlanAllows(input.presetId);
    theme.presetId = input.presetId;
  }
  if (input.logoUrl !== undefined) theme.logoUrl = input.logoUrl?.trim() || null;
  if (input.banner) theme.banner = { ...theme.banner, ...input.banner };
  if (input.colors) theme.colors = { ...theme.colors, ...input.colors };
  if (input.typography) theme.typography = { ...theme.typography, ...input.typography };
  if (input.layout) theme.layout = { ...theme.layout, ...input.layout };
  if (input.announcementBar) {
    theme.announcementBar = { ...theme.announcementBar, ...input.announcementBar };
  }

  await theme.save();
  return theme;
}

export async function publishStoreTheme(): Promise<IStoreTheme> {
  const theme = await getOrCreateStoreTheme();
  // A template that is already live stays publishable after a downgrade; a new one needs the plan.
  const livePresetId = theme.isPublished ? liveTheme(theme).presetId : null;
  if (theme.presetId !== livePresetId) await assertPlanAllows(theme.presetId);
  theme.published = snapshot(theme);
  theme.isPublished = true;
  theme.publishedAt = new Date();
  await theme.save();
  return theme;
}
