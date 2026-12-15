import { describe, it, expect } from 'vitest';
import { adjustItem, isDeloadNeeded } from '../../src/utils/progression.js';

const item = { exerciseId: 'squat', sets: 4, reps: 8, weightKg: 100, targetRpe: 8 };

// Arma las series de varias sesiones: sessions([6, 7]) = una serie a RPE 6 el día 1 y una
// a RPE 7 el día 2. Alcanza con una serie por sesión porque las reglas miran promedios.
function sessions(rpes) {
  return rpes.map((rpe, index) => ({ rpe, date: new Date(Date.UTC(2026, 11, index + 1)) }));
}

describe('adjustItem', () => {
  it('sube 5% el peso si el RPE promedio quedó 2 o más puntos por debajo del objetivo', () => {
    const next = adjustItem(item, sessions([6, 6]));
    expect(next).toEqual({ ...item, weightKg: 105 });
  });

  it('baja 5% el peso si el RPE promedio quedó 1 o más punto por encima del objetivo', () => {
    const next = adjustItem(item, sessions([9, 9]));
    expect(next).toEqual({ ...item, weightKg: 95 });
  });

  it('en rango mantiene el peso y suma una repetición', () => {
    const next = adjustItem(item, sessions([7, 8]));
    expect(next).toEqual({ ...item, reps: 9 });
  });

  it('en rango no pasa de 12 repeticiones', () => {
    expect(adjustItem({ ...item, reps: 12 }, sessions([8, 8])).reps).toBe(12);
    expect(adjustItem({ ...item, reps: 11 }, sessions([8, 8])).reps).toBe(12);
  });

  it('con 3 sesiones seguidas a RPE 9 o más hace descarga: -10% y targetRpe 6', () => {
    const next = adjustItem(item, sessions([9, 10, 9]));
    expect(next).toEqual({ ...item, weightKg: 90, targetRpe: 6 });
  });

  it('sin datos repite el ítem igual', () => {
    expect(adjustItem(item, [])).toEqual(item);
  });

  it('solo mira las últimas 2 sesiones para el promedio', () => {
    // La sesión vieja (RPE 10) no cuenta: las dos últimas dan 6, o sea "fácil".
    const logs = sessions([10, 6, 6]);
    expect(adjustItem(item, logs).weightKg).toBe(105);
  });

  it('no modifica el ítem que recibe', () => {
    const original = { ...item };
    adjustItem(item, sessions([6, 6]));
    expect(item).toEqual(original);
  });

  describe('redondeo a 2,5 kg', () => {
    it('redondea la suba al escalón más cercano', () => {
      // 70 * 1.05 = 73.5 → 72.5
      expect(adjustItem({ ...item, weightKg: 70 }, sessions([6, 6])).weightKg).toBe(72.5);
      // 42.5 * 1.05 = 44.625 → 45
      expect(adjustItem({ ...item, weightKg: 42.5 }, sessions([6, 6])).weightKg).toBe(45);
    });

    it('redondea la baja al escalón más cercano', () => {
      // 62.5 * 0.95 = 59.375 → 60
      expect(adjustItem({ ...item, weightKg: 62.5 }, sessions([9, 9])).weightKg).toBe(60);
    });

    it('una baja nunca termina más pesada que antes por culpa del redondeo', () => {
      // 4.5 * 0.95 = 4.275 → el escalón más cercano es 5, pero sería subir: queda en 4.5.
      expect(adjustItem({ ...item, weightKg: 4.5 }, sessions([9, 9])).weightKg).toBe(4.5);
    });
  });

  it('sin peso (peso corporal) no inventa kilos', () => {
    const bodyweight = { ...item, weightKg: null };
    expect(adjustItem(bodyweight, sessions([6, 6])).weightKg).toBeNull();
    expect(adjustItem(bodyweight, sessions([8, 8]))).toEqual({ ...bodyweight, reps: 9 });
  });
});

describe('isDeloadNeeded', () => {
  it('es true con 3 sesiones seguidas de RPE promedio 9 o más', () => {
    expect(isDeloadNeeded(sessions([9, 9, 10]))).toBe(true);
  });

  it('es false si alguna de las últimas 3 bajó de 9', () => {
    expect(isDeloadNeeded(sessions([9, 8, 9]))).toBe(false);
  });

  it('es false con menos de 3 sesiones', () => {
    expect(isDeloadNeeded(sessions([10, 10]))).toBe(false);
    expect(isDeloadNeeded([])).toBe(false);
  });

  it('agrupa por sesión: varias series del mismo día cuentan como una', () => {
    const day = (d) => new Date(Date.UTC(2026, 11, d));
    // Seis series a RPE 10, pero en solo 2 días: no hay 3 sesiones.
    const logs = [1, 1, 1, 2, 2, 2].map((d) => ({ rpe: 10, date: day(d) }));
    expect(isDeloadNeeded(logs)).toBe(false);
  });
});
