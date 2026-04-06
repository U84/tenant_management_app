import { formatCurrency, isTrue } from '../lib/api';

function getUnpaidElec(unit, electricity) {
  return electricity
    .filter(e => e.unit_id === unit.unit_id && !isTrue(e.is_paid))
    .reduce((s, e) => s + (parseFloat(e.bill_amount) || 0), 0);
}

function getUnitStatus(unit, tenants, payments, electricity = []) {
  if (!isTrue(unit.is_occupied)) return 'vacant';
  const tenant = tenants.find(t => t.unit_id === unit.unit_id);
  if (!tenant) return 'vacant';

  const rentAmount = parseFloat(tenant.rent_amount) || 0;
  const unpaidElec = getUnpaidElec(unit, electricity);
  const totalDue = rentAmount + unpaidElec;

  const paid = payments
    .filter(p => p.tenant_id === tenant.tenant_id)
    .reduce((sum, p) => sum + (parseFloat(p.amount_paid) || 0), 0);

  if (paid <= 0) return 'due';
  if (paid < totalDue) return 'partial';
  return 'paid';
}

const STATUS_COLORS = {
  paid: '#22c55e',
  partial: '#f59e0b',
  due: '#ef4444',
  vacant: '#9ca3af',
};

const STATUS_LABELS = {
  paid: 'Paid',
  partial: 'Partial',
  due: 'Due',
  vacant: 'Vacant',
};

export default function UnitGrid({ building, units, tenants, payments, electricity = [], onUnitTap }) {
  const buildingUnits = units
    .filter(u => u.building === building)
    .sort((a, b) => {
      const af = parseInt(a.floor), bf = parseInt(b.floor);
      const an = parseInt(a.unit_no), bn = parseInt(b.unit_no);
      return af !== bf ? af - bf : an - bn;
    });

  const floors = [1, 2, 3, 4];

  return (
    <div className="unit-grid-section">
      <h2 className="building-title">Building {building}</h2>
      <div className="unit-grid">
        {floors.map(floor => (
          <div key={floor} className="floor-row">
            <span className="floor-label">F{floor}</span>
            {buildingUnits
              .filter(u => parseInt(u.floor) === floor)
              .map(unit => {
                const status = getUnitStatus(unit, tenants, payments, electricity);
                const tenant = tenants.find(t => t.unit_id === unit.unit_id);
                return (
                  <button
                    key={unit.unit_id}
                    className="unit-card"
                    style={{ borderColor: STATUS_COLORS[status], backgroundColor: STATUS_COLORS[status] + '22' }}
                    onClick={() => onUnitTap(unit, tenant, status)}
                  >
                    <span className="unit-label">{unit.label}</span>
                    <span className="unit-status" style={{ color: STATUS_COLORS[status] }}>
                      {STATUS_LABELS[status]}
                    </span>
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}

export { getUnitStatus, getUnpaidElec, STATUS_COLORS };
