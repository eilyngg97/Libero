import React from 'react';
import { Link } from 'react-router-dom';
import AutoAwesomeRounded from '@mui/icons-material/AutoAwesomeRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import { hasPermission } from '../../utils/permissions';

export default function WrappedDashboardCard() {
  if (!hasPermission('dashboard.stats')) return null;

  const year = new Date().getUTCFullYear();

  return (
    <section className="dashboard-wrapped-card" aria-labelledby="dashboard-wrapped-title">
      <span className="dashboard-wrapped-year" aria-hidden="true">{year}</span>
      <div className="dashboard-wrapped-eyebrow"><AutoAwesomeRounded aria-hidden="true" />APEX WRAPPED / {year}</div>
      <h3 id="dashboard-wrapped-title">Un año que vale<br />la pena contar.</h3>
      <p>La historia de tu academia, en cifras.<br />Revívela y compártela con tu equipo.</p>
      <Link to="/estadisticas/wrapped">Ver mi Wrapped<ArrowForwardRounded aria-hidden="true" /></Link>
    </section>
  );
}
