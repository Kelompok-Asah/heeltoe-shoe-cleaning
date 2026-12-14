import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router-dom'

// Halaman publik
const HomePage = lazy(() => import('./pages/HomePage'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const TrackPage = lazy(() => import('./pages/TrackPage'))

// Layout dashboard
const DashboardLayout = lazy(() => import('./layouts/DashboardLayout'))

// Halaman dashboard
const DashboardHome = lazy(() => import('./pages/dashboard/DashboardHome'))
const CashierPage = lazy(() => import('./pages/dashboard/CashierPage'))
const OrdersPage = lazy(() => import('./pages/dashboard/OrdersPage'))
const OrderDetailPage = lazy(() => import('./pages/dashboard/OrderDetailPage'))
const ProductionPage = lazy(() => import('./pages/dashboard/ProductionPage'))
const TasksPage = lazy(() => import('./pages/dashboard/TasksPage'))
const UnitSearchPage = lazy(() => import('./pages/dashboard/UnitSearchPage'))
const DispatchPage = lazy(() => import('./pages/dashboard/DispatchPage'))
const CourierPage = lazy(() => import('./pages/dashboard/CourierPage'))
const InventoryPage = lazy(() => import('./pages/dashboard/InventoryPage'))
const ServicesPage = lazy(() => import('./pages/dashboard/ServicesPage'))
const ReportPage = lazy(() => import('./pages/dashboard/ReportPage'))
const AnalyticsPage = lazy(() => import('./pages/dashboard/AnalyticsPage'))
const ReviewsPage = lazy(() => import('./pages/dashboard/ReviewsPage'))
const MessagesPage = lazy(() => import('./pages/dashboard/MessagesPage'))
const UsersPage = lazy(() => import('./pages/dashboard/UsersPage'))
const SettingsPage = lazy(() => import('./pages/dashboard/SettingsPage'))
const DisputePage = lazy(() => import('./pages/dashboard/DisputePage'))
const DisputeDetailPage = lazy(() => import('./pages/dashboard/DisputeDetailPage'))

// ChatWidget tetap menggunakan import biasa.
// Integrasi chatbot tidak diubah pada optimasi ini.
import ChatWidget from './components/orders/ChatWidget'

function RouteLoadingFallback() {
  return (
    <div
      className="empty"
      role="status"
      aria-live="polite"
      style={{ padding: 80 }}
    >
      <span className="spinner" aria-hidden="true" />
      <p>Memuat halaman...</p>
    </div>
  )
}

export default function App() {
  return (
    <>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          {/* Halaman publik */}
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/lacak" element={<TrackPage />} />

          {/* Dashboard staf */}
          <Route path="/app" element={<DashboardLayout />}>
            <Route path="dashboard" element={<DashboardHome />} />

            {/* Kasir */}
            <Route path="kasir" element={<CashierPage />} />

            {/* Daftar dan detail order */}
            <Route path="orders" element={<OrdersPage />} />
            <Route path="orders/:status" element={<OrdersPage />} />
            <Route path="order/:id" element={<OrderDetailPage />} />

            {/* Produksi */}
            <Route path="produksi" element={<ProductionPage />} />

            {/* Tugas pengerjaan per barang */}
            <Route path="tugas" element={<TasksPage />} />

            {/* Pencarian lokasi barang */}
            <Route path="barang" element={<UnitSearchPage />} />

            {/* Delivery & dispatch */}
            <Route path="dispatch" element={<DispatchPage />} />

            {/* Tugas kurir */}
            <Route path="kurir" element={<CourierPage />} />

            {/* Inventori */}
            <Route path="inventori" element={<InventoryPage />} />

            {/* Layanan & resep */}
            <Route path="layanan" element={<ServicesPage />} />

            {/* Dispute */}
            <Route path="dispute" element={<DisputePage />} />
            <Route path="dispute/:id" element={<DisputeDetailPage />} />

            {/* Laporan */}
            <Route path="laporan" element={<ReportPage />} />
            <Route path="analitik" element={<AnalyticsPage />} />
            <Route path="ulasan" element={<ReviewsPage />} />

            {/* Pesan website */}
            <Route path="pesan" element={<MessagesPage />} />

            {/* Manajemen pengguna */}
            <Route path="pengguna" element={<UsersPage />} />

            {/* Pengaturan usaha */}
            <Route path="pengaturan" element={<SettingsPage />} />
          </Route>
        </Routes>
      </Suspense>

      {/* Widget Chatbot tampil mengambang di pojok kanan bawah */}
      <ChatWidget />
    </>
  )
}