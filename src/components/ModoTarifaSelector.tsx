import { useQuery } from '@tanstack/react-query';
import { Boxes, Tag } from 'lucide-react';
import {
  tarifaInventarioService,
  type ArticuloTarifa,
  type ModoTarifa,
} from '../services/tarifaInventario.service';

interface Props {
  modo: ModoTarifa;
  onModo: (modo: ModoTarifa) => void;
  /** Clave de la operación elegida (modo operación), p. ej. "PANTALLA". */
  articuloClave: string | null;
  onArticulo: (art: ArticuloTarifa) => void;
  plaza?: string;
  formato?: string;
  tipo?: string;
  isDark: boolean;
  disabled?: boolean;
}

const fmt = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

/**
 * Cómo se cobra un circuito (demo SANKOFA):
 *  - Por inventario: no hay tarifa de circuito; cada cara reservada cobra la suya.
 *  - Por artículo: tarifa fija de un formato cuyo inventario tiene un solo precio.
 */
export function ModoTarifaSelector({ modo, onModo, articuloClave, onArticulo, plaza, formato, tipo, isDark, disabled }: Props) {
  const { data: articulos = [] } = useQuery({
    queryKey: ['articulos-tarifa'],
    queryFn: () => tarifaInventarioService.getArticulos(),
    staleTime: 5 * 60_000,
  });
  const { data: rango } = useQuery({
    queryKey: ['rango-tarifas', plaza || '', formato || '', tipo || ''],
    queryFn: () => tarifaInventarioService.getRango({ plaza, formato, tipo }),
    enabled: modo === 'inventario',
    staleTime: 60_000,
  });

  const boton = (activo: boolean) =>
    `flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors disabled:opacity-50 ${
      activo
        ? 'bg-purple-600 text-white'
        : isDark ? 'text-zinc-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
    }`;
  const nota = `text-[11px] mt-1.5 ${isDark ? 'text-zinc-500' : 'text-gray-500'}`;

  return (
    <div>
      <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Cómo se cobra</label>
      <div className={`mt-1 flex gap-1 p-1 rounded-lg border ${isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-gray-50 border-gray-200'}`} role="radiogroup" aria-label="Cómo se cobra el circuito">
        <button type="button" role="radio" aria-checked={modo === 'inventario'} disabled={disabled} className={boton(modo === 'inventario')} onClick={() => onModo('inventario')}>
          <Boxes className="h-3.5 w-3.5" /> Por inventario
        </button>
        <button type="button" role="radio" aria-checked={modo === 'articulo'} disabled={disabled || articulos.length === 0} className={boton(modo === 'articulo')} onClick={() => onModo('articulo')}>
          <Tag className="h-3.5 w-3.5" /> Por operación
        </button>
      </div>

      {modo === 'inventario' ? (
        <p className={nota}>
          Solo pides cuántas caras: cada cara reservada cobra la tarifa de su inventario
          {rango && rango.caras > 0
            ? <> ({rango.min === rango.max ? fmt(rango.min) : <>entre {fmt(rango.min)} y {fmt(rango.max)}</>} en {rango.caras} {rango.caras === 1 ? 'cara' : 'caras'} con este filtro).</>
            : '.'}
        </p>
      ) : (
        <div className="mt-2">
          <select
            value={articuloClave || ''}
            disabled={disabled}
            onChange={(e) => {
              const art = articulos.find((a) => a.clave === e.target.value);
              if (art) onArticulo(art);
            }}
            className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50`}
            aria-label="Operación"
          >
            <option value="">Elige una operación</option>
            {articulos.map((a) => (
              <option key={a.clave} value={a.clave}>
                {a.nombre} · {fmt(a.tarifa)} por cara · {a.caras} {a.caras === 1 ? 'cara' : 'caras'}
              </option>
            ))}
          </select>
          <p className={nota}>Solo aparecen los formatos donde todas las caras tienen el mismo precio. La tarifa queda fija.</p>
        </div>
      )}
    </div>
  );
}
