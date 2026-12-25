import type { ThemePresetDefinition } from './themePresets';

export const TEMPLATE_IDS = [
  'roast-house',
  'everyday-green',
  'rose-beauty',
  'mono-sole',
  'soft-act',
  'stone-step',
  'soft-forms',
  'pure-leaf',
  'night-tailor',
  'soft-veil',
  'silver-muse',
  'arctic-peak',
  'device-grey',
  'street-mono',
  'lavender-lab',
  'forest-root',
  'dew-stone',
  'wild-scent',
  'twilight-serum',
  'big-market',
  'fresh-basket',
  'olive-stone',
  'artisan-clay',
  'tea-ritual',
  'warm-lamp',
  'trend-pop',
  'ivory-style',
  'street-code',
  'bean-leaf',
  'vibe-flame',
  'blue-hearth',
  'night-garden',
  'amber-parfum',
  'palm-botanic',
  'glow-garden',
  'modern-wardrobe',
  'veran-minimal',
] as const;

// id|name|primary|secondary|background|surface|text|accent|heading|body|columns|card|header|tier
const ROWS = `
roast-house|Roast House|#4f8f89|#c79a74|#2e1f1a|#43302a|#f6e9de|#5a4136|M|I|3|r|l|FREE
everyday-green|Everyday Green|#0f3d2e|#2f6b52|#faf8f3|#ffffff|#10231b|#e9e4d3|F|D|4|r|l|FREE
rose-beauty|Rose Beauty|#a5546a|#7d3f55|#fdf8f8|#ffffff|#2a1a20|#f3dde0|P|D|4|s|l|FREE
mono-sole|Mono Sole|#111111|#b8955a|#ffffff|#f5f5f5|#111111|#e9e9e9|J|I|4|r|l|FREE
soft-act|Soft Act|#141414|#6b655e|#ffffff|#f3f0ec|#141414|#dcd5cd|P|I|4|r|l|FREE
stone-step|Stone Step|#141210|#857565|#f4f0e6|#ebe6da|#141210|#d8d1c4|C|I|4|s|c|FREE
soft-forms|Soft Forms|#432c18|#7d8560|#efebe0|#ffffff|#2e2118|#aeb393|F|M|3|r|l|FREE
pure-leaf|Pure Leaf|#33561f|#5c7d45|#fbfcf8|#ffffff|#1c2c14|#e3ead8|P|D|4|s|l|FREE
night-tailor|Night Tailor|#9c7a48|#c9a56c|#0e0c0a|#191613|#f1e9dc|#2b241b|C|I|4|s|l|PRO
soft-veil|Soft Veil|#111111|#7a1f2b|#f4f4f4|#ffffff|#161616|#dedede|C|D|3|r|c|GROWTH
silver-muse|Silver Muse|#1a1a18|#8d8780|#f3f1ed|#e8e4de|#1a1a18|#d9d2c8|M|I|3|r|c|GROWTH
arctic-peak|Arctic Peak|#263d52|#6f8ca3|#516a80|#b4c8d8|#ffffff|#34495e|A|M|4|s|l|GROWTH
device-grey|Device Grey|#111111|#6e7885|#f6f6f7|#ffffff|#141414|#c3c9d1|M|M|4|s|c|FREE
street-mono|Street Mono|#0c0c0c|#555555|#e8e6e2|#f7f6f4|#0c0c0c|#cfccc6|J|I|4|s|c|GROWTH
lavender-lab|Lavender Lab|#6a3f9e|#8b62bd|#fcfaff|#ffffff|#1f1630|#ece3f7|P|D|4|r|l|GROWTH
forest-root|Forest Root|#6b7f3a|#8fa356|#0f1a10|#1d2a1c|#f0eddc|#26371f|C|D|4|r|l|PRO
dew-stone|Dew Stone|#607848|#8a9f6b|#121d17|#22302a|#eef0e4|#2c3d30|C|M|2|r|l|PRO
wild-scent|Wild Scent|#2f5a43|#c9bd96|#10291f|#183629|#f1ecdc|#214636|C|M|3|s|l|PRO
twilight-serum|Twilight Serum|#8a6a92|#b794b0|#4d414f|#6a5a6c|#fbf1f4|#76637a|C|M|3|r|c|PRO
big-market|Big Market|#15171c|#c4302b|#ffffff|#f6f7f8|#15171c|#eef0f3|J|I|4|r|l|FREE
fresh-basket|Fresh Basket|#14803c|#e8721c|#ffffff|#f7faf5|#132a19|#e4f2df|J|D|4|r|l|FREE
olive-stone|Olive Stone|#1c1e18|#62644f|#ece8e1|#f7f4ef|#20211b|#8a8b75|C|I|4|s|l|GROWTH
artisan-clay|Artisan Clay|#a4461f|#1e3a5f|#f8efe2|#fffaf2|#1d2433|#ecd8bd|F|D|4|r|l|GROWTH
tea-ritual|Tea Ritual|#26381f|#8a3b2e|#f1e8d3|#fbf5e6|#232a1b|#ddd0ae|C|C|4|s|c|GROWTH
warm-lamp|Warm Lamp|#b85412|#2a2019|#f8f1e8|#ffffff|#221a14|#f0dcc6|F|M|4|r|l|FREE
trend-pop|Trend Pop|#d9480f|#111111|#ffffff|#f7f7f7|#141414|#ffe3d6|J|J|4|r|l|FREE
ivory-style|Ivory Style|#15110e|#8b6a3e|#fbf9f6|#f3eee7|#15110e|#e8ded0|F|D|4|s|l|GROWTH
street-code|Street Code|#0d0d0d|#6b4a35|#efedea|#ffffff|#0d0d0d|#252525|A|I|4|s|l|GROWTH
bean-leaf|Bean and Leaf|#3f6b4c|#d9713c|#f6efdf|#fdf9ee|#1f241d|#a9bfa0|M|M|3|r|l|FREE
vibe-flame|Vibe Flame|#111111|#b3202c|#ffffff|#f5f5f5|#111111|#e8754a|A|J|4|r|l|PRO
blue-hearth|Blue Hearth|#6e101f|#2c3e55|#a9bccf|#c3d1df|#17243a|#8fa5bd|F|M|4|r|l|PRO
night-garden|Night Garden|#8a7440|#3c6650|#0b231b|#12322a|#eef0d8|#1a4033|C|M|3|s|l|PRO
amber-parfum|Amber Parfum|#111111|#8c6a3f|#faf6f0|#ffffff|#15110d|#ead9c3|F|D|4|r|l|PRO
palm-botanic|Palm Botanic|#47552a|#8b8a45|#fdf9f0|#f2eee4|#252a18|#dcd99f|F|D|3|r|c|GROWTH
glow-garden|Glow Garden|#4e6b2a|#7c9350|#eef0e2|#fbfbf4|#19250f|#dbe3c6|P|M|4|r|c|GROWTH
modern-wardrobe|Modern Wardrobe|#0a0a0a|#77706a|#f7f6f4|#ffffff|#0a0a0a|#e8e4df|J|M|4|r|l|PRO
veran-minimal|Veran Minimal|#1b1917|#78716c|#fafaf9|#ffffff|#1b1917|#e7e5e4|P|I|4|s|c|PRO
`;

const FONTS: Record<string, string> = { M: 'Manrope', F: 'Fraunces', I: 'Inter', D: 'DM Sans', P: 'Playfair Display', J: 'Plus Jakarta Sans', C: 'Cormorant Garamond', A: 'Anton' };

export const TEMPLATE_PRESETS: ThemePresetDefinition[] = ROWS.trim().split('\n').map((row) => {
  const [id, name, primary, secondary, background, surface, text, accent, h, b, cols, card, header, tier] =
    row.split('|') as string[];
  return {
    id: id as ThemePresetDefinition['id'],
    name: name!,
    description: `${name} storefront template.`,
    tier: (tier as 'FREE' | 'GROWTH' | 'PRO') || 'FREE',
    previewImage: `/templates/${id}.jpg`,
    colors: { primary: primary!, secondary: secondary!, background: background!, surface: surface!, text: text!, accent: accent! },
    typography: { headingFont: FONTS[h!]!, bodyFont: FONTS[b!]! },
    layout: {
      headerStyle: header === 'c' ? 'centered' : 'left',
      productColumns: Number(cols) as 2 | 3 | 4,
      cardStyle: card === 's' ? 'sharp' : 'rounded',
    },
  };
});
