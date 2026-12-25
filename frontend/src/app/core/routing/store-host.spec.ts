import { getStoreSlugFromHost, storefrontUrl } from './store-host';

describe('store host', () => {
  it('reads the slug from a store subdomain', () => {
    expect(getStoreSlugFromHost('botanical-studio.storva.online')).toBe('botanical-studio');
  });

  it('ignores the platform, reserved and foreign hosts', () => {
    for (const host of ['storva.online', 'www.storva.online', 'api.storva.online',
      'a.b.storva.online', 'shop.example.com', 'evilstorva.online', 'localhost']) {
      expect(getStoreSlugFromHost(host)).toBe(null);
    }
  });

  it('builds the public store address', () => {
    expect(storefrontUrl('my-shop', 'storva.online')).toBe('https://my-shop.storva.online');
    expect(storefrontUrl('my-shop', 'localhost')).toBe('/shop/my-shop');
  });
});
