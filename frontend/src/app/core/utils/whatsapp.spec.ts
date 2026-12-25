import { whatsappOrderLink } from './whatsapp';

describe('whatsappOrderLink', () => {
  it('adds +91 to a 10 digit number and encodes the message', () => {
    expect(whatsappOrderLink('98765 43210', ['Hi', 'Cake x 2'])).toBe(
      'https://wa.me/919876543210?text=Hi%0ACake%20x%202',
    );
  });

  it('returns null without a usable number', () => {
    expect(whatsappOrderLink(null, ['Hi'])).toBeNull();
    expect(whatsappOrderLink('123', ['Hi'])).toBeNull();
  });
});
