import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { Carrito } from './carrito';
import { CartService } from '../../services/cart';
import { MenuAdditional } from '../../models/menu';
import { MenuService } from '../../services/menu';

describe('Carrito Page', () => {
  let component: Carrito;
  let fixture: ComponentFixture<Carrito>;
  let cartService: CartService;
  let getAdditionals: (categoryId: number) => Observable<MenuAdditional[]>;

  beforeEach(async () => {
    localStorage.clear();
    getAdditionals = (categoryId) => of(categoryId === 4 ? [
      { id: 1, categoria_id: 4, nombre: 'Cheddar', descripcion: null, precio: 500, activo: true },
      { id: 2, categoria_id: 4, nombre: 'Panceta', descripcion: null, precio: 700, activo: true },
      { id: 3, categoria_id: 4, nombre: 'Huevo', descripcion: null, precio: 300, activo: true },
    ] : []);
    await TestBed.configureTestingModule({
      imports: [Carrito],
      providers: [
        provideRouter([]),
        {
          provide: MenuService,
          useValue: {
            getAdditionals: (categoryId: number) => getAdditionals(categoryId),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Carrito);
    component = fixture.componentInstance;
    cartService = TestBed.inject(CartService);
    cartService.clear();
    await fixture.whenStable();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('debe crearse correctamente', () => {
    expect(component).toBeTruthy();
  });

  it('debe mostrar mensaje de carrito vacio cuando no hay items', () => {
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Tu carrito está vacío');
    expect(compiled.textContent).not.toContain('Cargar productos de prueba');
  });

  it('debe listar los productos y mostrar el total cuando hay items', () => {
    cartService.addItem({
      productoId: 10,
      nombre: 'Burger Artesanal',
      precioUnitario: 1200,
      cantidad: 2,
      adicionales: [],
    });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Burger Artesanal');
    expect(compiled.textContent).toContain('Resumen de compra');
    expect(compiled.textContent).toContain('Continuar compra');
  });

  it('debe incrementar y decrementar la cantidad del item', () => {
    cartService.addItem({
      productoId: 10,
      nombre: 'Burger Artesanal',
      precioUnitario: 1200,
      cantidad: 2,
      adicionales: [],
    });
    fixture.detectChanges();

    const idTemporal = cartService.items()[0].idTemporal;
    component.increment(idTemporal);
    expect(cartService.items()[0].cantidad).toBe(3);

    component.decrement(idTemporal);
    expect(cartService.items()[0].cantidad).toBe(2);
  });

  it('debe eliminar un item del carrito', () => {
    cartService.addItem({
      productoId: 10,
      nombre: 'Burger Artesanal',
      precioUnitario: 1200,
      cantidad: 2,
      adicionales: [],
    });
    fixture.detectChanges();

    const idTemporal = cartService.items()[0].idTemporal;
    component.remove(idTemporal);
    expect(cartService.items().length).toBe(0);
  });

  it('debe permitir editar adicionales por ID aunque la categoría no esté predefinida', async () => {
    cartService.addItem({
      productoId: 10,
      nombre: 'Burger Artesanal',
      precioUnitario: 1200,
      cantidad: 2,
      categoriaId: 4,
      categoriaNombre: 'Empanadas',
      adicionales: [{ id: 1, nombre: 'Cheddar', precio: 500 }],
    });
    fixture.detectChanges();
    await fixture.whenStable();

    component.editarAdicionales(cartService.items()[0]);
    component.toggleAdicional(1);
    component.toggleAdicional(2);
    component.toggleAdicional(3);
    component.guardarAdicionales();

    expect(cartService.items()).toHaveLength(1);
    expect(cartService.items()[0].idTemporal).toBe('10_2-3');
    expect(cartService.items()[0].adicionales.map((adicional) => adicional.id)).toEqual([2, 3]);
    expect(cartService.items()[0].subtotal).toBe(4400);
    expect(component.editingItem()).toBeNull();
  });

  it('no ofrece editar adicionales si la categoría no tiene adicionales activos', async () => {
    cartService.addItem({
      productoId: 11,
      nombre: 'Ensalada mixta',
      precioUnitario: 900,
      cantidad: 1,
      categoriaId: 9,
      categoriaNombre: 'Ensaladas',
      adicionales: [],
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.puedeEditarAdicionales(cartService.items()[0])).toBe(false);
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Editar adicionales');
  });

  it('muestra y permite reintentar un error al cargar adicionales del carrito', async () => {
    let attempts = 0;
    getAdditionals = (categoryId) => {
      if (categoryId === 10 && attempts++ === 0) {
        return throwError(() => new Error('API no disponible'));
      }
      return of([]);
    };
    cartService.addItem({
      productoId: 12,
      nombre: 'Milanesa',
      precioUnitario: 1500,
      cantidad: 1,
      categoriaId: 10,
      categoriaNombre: 'Milanesas',
      adicionales: [],
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const item = cartService.items()[0];
    expect(component.errorDeAdicionales(item)).toContain('No se pudieron cargar');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Reintentar');

    component.reintentarCargaAdicionales(item);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(attempts).toBe(2);
    expect(component.errorDeAdicionales(item)).toBe('');
    expect(component.puedeEditarAdicionales(item)).toBe(false);
  });
});
