import { NavLink, Route, Routes } from 'react-router';
import { CategorizePage } from './categorize/CategorizePage';
import { HomePage } from './HomePage';
import { OverviewPage } from './overview/OverviewPage';
import { SavingsPage } from './savings/SavingsPage';
import { SpendPage } from './spend/SpendPage';
import { SuppliersPage } from './suppliers/SuppliersPage';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-1.5 text-sm font-medium ${
    isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900'
  }`;

export function App() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <nav aria-label="Main" className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-3">
          <span className="mr-4 font-semibold tracking-tight">Spend Lens</span>
          <NavLink to="/overview" className={navClass}>
            Overview
          </NavLink>
          <NavLink to="/" end className={navClass}>
            Import
          </NavLink>
          <NavLink to="/spend" className={navClass}>
            Spend table
          </NavLink>
          <NavLink to="/suppliers" className={navClass}>
            Suppliers
          </NavLink>
          <NavLink to="/savings" className={navClass}>
            Savings
          </NavLink>
          <NavLink to="/categorize" className={navClass}>
            Categorize
          </NavLink>
        </nav>
      </header>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/spend" element={<SpendPage />} />
        <Route path="/suppliers" element={<SuppliersPage />} />
        <Route path="/savings" element={<SavingsPage />} />
        <Route path="/categorize" element={<CategorizePage />} />
      </Routes>
    </div>
  );
}
