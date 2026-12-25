import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QrMenuDemoComponent } from './qr-menu-demo.component';

describe('QrMenuDemoComponent', () => {
  it('adds valid dishes to the preview and rejects invalid ones', async () => {
    await TestBed.configureTestingModule({
      imports: [QrMenuDemoComponent],
      providers: [provideRouter([])],
    }).compileComponents();
    const c = TestBed.createComponent(QrMenuDemoComponent).componentInstance;
    const input = (value: string) => Object.assign(document.createElement('input'), { value });

    c.add(input('Tea'), input(''), input('0'));
    expect(c.items().length).toBe(0);
    c.add(input('Tea'), input(''), input('15'));
    expect(c.groups()[0][0]).toBe('Menu');
    c.remove(c.items()[0].id);
    expect(c.items().length).toBe(0);
  });
});
