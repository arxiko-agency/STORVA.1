// Keep in step with backend/src/utils/indianStates.ts
export const INDIAN_STATES: readonly string[] = [
  'Andaman and Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

/** Old free-text spellings and codes that may already be saved. */
const ALIASES: Record<string, string> = {
  an: 'Andaman and Nicobar Islands', ap: 'Andhra Pradesh', ar: 'Arunachal Pradesh', as: 'Assam',
  br: 'Bihar', ch: 'Chandigarh', cg: 'Chhattisgarh', ct: 'Chhattisgarh', chattisgarh: 'Chhattisgarh',
  dh: 'Dadra and Nagar Haveli and Daman and Diu', dn: 'Dadra and Nagar Haveli and Daman and Diu',
  dd: 'Dadra and Nagar Haveli and Daman and Diu', dl: 'Delhi', newdelhi: 'Delhi', nctofdelhi: 'Delhi',
  ga: 'Goa', gj: 'Gujarat', hr: 'Haryana', hp: 'Himachal Pradesh', jk: 'Jammu and Kashmir',
  jandk: 'Jammu and Kashmir', jh: 'Jharkhand', ka: 'Karnataka', kl: 'Kerala', keralam: 'Kerala',
  la: 'Ladakh', ld: 'Lakshadweep', mp: 'Madhya Pradesh', mh: 'Maharashtra', mn: 'Manipur',
  ml: 'Meghalaya', mz: 'Mizoram', nl: 'Nagaland', od: 'Odisha', or: 'Odisha', orissa: 'Odisha',
  py: 'Puducherry', pondicherry: 'Puducherry', pb: 'Punjab', rj: 'Rajasthan', sk: 'Sikkim',
  tn: 'Tamil Nadu', ts: 'Telangana', tg: 'Telangana', tr: 'Tripura', up: 'Uttar Pradesh',
  uk: 'Uttarakhand', ua: 'Uttarakhand', uttaranchal: 'Uttarakhand', wb: 'West Bengal',
};

const key = (value: string): string => value.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
const BY_KEY = new Map<string, string>([
  ...INDIAN_STATES.map((name): [string, string] => [key(name), name]),
  ...Object.entries(ALIASES),
]);

/** Returns the official name, or null when the text is not an Indian state or UT. */
export function normalizeState(value: string | null | undefined): string | null {
  return BY_KEY.get(key(value ?? '')) ?? null;
}
