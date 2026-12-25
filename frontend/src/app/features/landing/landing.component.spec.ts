import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { LandingComponent } from './landing.component';

describe('LandingComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LandingComponent],
      providers: [provideRouter([]), provideHttpClient()],
    }).compileComponents();
  });

  const render = () => {
    const fixture = TestBed.createComponent(LandingComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('shows the product introduction and login entry points', () => {
    const el = render().nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Launch your online store');
    expect(el.querySelector('a[href="/login"]')).not.toBeNull();
    expect(el.textContent).not.toContain('PART 1');
  });

  it('previews a safe shop address', () => {
    const fixture = render();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector('input')!;
    input.value = '  Anu’s Spices! ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).toContain('storva.online/shop/anu-s-spices');
  });
});
