import { ThemePresetId } from '../models/StoreTheme.model';
import { TEMPLATE_PRESETS } from './templatePresets';

export interface ThemePresetDefinition {
  id: ThemePresetId;
  name: string;
  description: string;
  tier?: 'FREE' | 'GROWTH' | 'PRO';
  previewImage?: string;
  colors: {
    primary: string;
    secondary: string;
    background: string;
    surface: string;
    text: string;
    accent: string;
  };
  typography: {
    headingFont: string;
    bodyFont: string;
  };
  layout: {
    headerStyle: 'left' | 'centered';
    productColumns: 2 | 3 | 4;
    cardStyle: 'rounded' | 'sharp' | 'elevated';
  };
}

export const THEME_PRESETS: ThemePresetDefinition[] = [
  {
    id: 'verdant-classic',
    name: 'Verdant Classic',
    description: 'Signature STORVA forest green, mint, and crisp white.',
    colors: {
      primary: '#163832',
      secondary: '#235347',
      background: '#f6faf7',
      surface: '#ffffff',
      text: '#051f20',
      accent: '#daf1de',
    },
    typography: { headingFont: 'Inter', bodyFont: 'Inter' },
    layout: { headerStyle: 'left', productColumns: 3, cardStyle: 'rounded' },
  },
  {
    id: 'botanical-minimal',
    name: 'Botanical Minimal',
    description: 'Airy editorial layout with soft sage accents.',
    colors: {
      primary: '#1b4332',
      secondary: '#40916c',
      background: '#ffffff',
      surface: '#f8fbf9',
      text: '#081c15',
      accent: '#d8f3dc',
    },
    typography: { headingFont: 'Playfair Display', bodyFont: 'Inter' },
    layout: { headerStyle: 'centered', productColumns: 3, cardStyle: 'sharp' },
  },
  {
    id: 'obsidian-luxe',
    name: 'Obsidian Luxe',
    description: 'High-contrast dark ink and emerald-tinted surfaces.',
    colors: {
      primary: '#10b981',
      secondary: '#059669',
      background: '#090d0c',
      surface: '#111917',
      text: '#f3faf6',
      accent: '#064e3b',
    },
    typography: { headingFont: 'Plus Jakarta Sans', bodyFont: 'Inter' },
    layout: { headerStyle: 'centered', productColumns: 4, cardStyle: 'elevated' },
  },
  {
    id: 'terracotta-craft',
    name: 'Terracotta Craft',
    description: 'Warm artisanal palette for handmade & lifestyle brands.',
    colors: {
      primary: '#9c4221',
      secondary: '#c05621',
      background: '#fffaf5',
      surface: '#ffffff',
      text: '#2d1a12',
      accent: '#feebc8',
    },
    typography: { headingFont: 'Merriweather', bodyFont: 'Inter' },
    layout: { headerStyle: 'left', productColumns: 3, cardStyle: 'rounded' },
  },
  {
    id: 'nordic-clean',
    name: 'Nordic Clean',
    description: 'Minimal monochrome grid focused on product photography.',
    colors: {
      primary: '#111827',
      secondary: '#374151',
      background: '#f9fafb',
      surface: '#ffffff',
      text: '#111827',
      accent: '#e5e7eb',
    },
    typography: { headingFont: 'DM Sans', bodyFont: 'DM Sans' },
    layout: { headerStyle: 'left', productColumns: 4, cardStyle: 'sharp' },
  },
  ...TEMPLATE_PRESETS,
];
