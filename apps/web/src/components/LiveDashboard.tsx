/**
 * Live launch dashboard — real-time user & storefront stats
 * Located at: /dashboard/stats or as a separate admin page
 */
import React, { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://api.koraa.cm/api/v1";

interface Stats {
  timestamp: string;
  users: { total: number; this_hour: number };
  storefronts: { total: number; this_hour: number };
}

interface Storefront {
  id: string;
  name: string;
  subdomain: string;
  url: string;
  merchant: string;
  created_at: string;
  product_count: number;
}

export function LiveDashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [storefronts, setStorefronts] = useState<Storefront[]>([]);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  // Fetch stats every 2 seconds
  useEffect(() => {
    const fetchStats = async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${API_URL}/stats/live/`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        setStats(data);
        setLastUpdate(new Date());
      } catch (err) {
        console.error("Failed to fetch stats:", err);
      }
    };

    fetchStats();
    const interval = setInterval(fetchStats, 2000);
    return () => clearInterval(interval);
  }, []);

  // Fetch storefronts every 5 seconds
  useEffect(() => {
    const fetchStorefronts = async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${API_URL}/stats/storefronts/?limit=15`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        setStorefronts(data.storefronts || []);
      } catch (err) {
        console.error("Failed to fetch storefronts:", err);
      }
    };

    fetchStorefronts();
    const interval = setInterval(fetchStorefronts, 5000);
    return () => clearInterval(interval);
  }, []);

  if (!stats) {
    return (
      <div className="flex items-center justify-center h-screen" style={{background: "var(--surface-950)"}}>
        <div style={{color: "var(--text-primary)", fontSize: "18px"}}>Loading live stats...</div>
      </div>
    );
  }

  const usersTotal = stats?.users?.total ?? 0;
  const usersThisHour = stats?.users?.this_hour ?? 0;
  const storesTotal = stats?.storefronts?.total ?? 0;
  const storesThisHour = stats?.storefronts?.this_hour ?? 0;

  return (
    <div className="p-8 bg-gray-50 min-h-screen">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-gray-900">Koraa Launch Stats</h1>
          <p className="text-gray-600 mt-2">
            Live metrics from {lastUpdate?.toLocaleTimeString() || "—"}
          </p>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          {/* Total Users */}
          <div className="bg-white rounded-lg shadow p-6">
            <div className="text-gray-600 text-sm font-medium">Total Users</div>
            <div className="text-4xl font-bold text-blue-600 mt-2">
              {usersTotal.toLocaleString()}
            </div>
            <div className="text-green-600 text-sm mt-2">
              +{usersThisHour} this hour
            </div>
          </div>

          {/* Total Storefronts */}
          <div className="bg-white rounded-lg shadow p-6">
            <div className="text-gray-600 text-sm font-medium">Storefronts</div>
            <div className="text-4xl font-bold text-purple-600 mt-2">
              {storesTotal.toLocaleString()}
            </div>
            <div className="text-green-600 text-sm mt-2">
              +{storesThisHour} this hour
            </div>
          </div>

          {/* Avg Users per Storefront */}
          <div className="bg-white rounded-lg shadow p-6">
            <div className="text-gray-600 text-sm font-medium">Avg Store Size</div>
            <div className="text-4xl font-bold text-indigo-600 mt-2">
              {storesTotal > 0
                ? (usersTotal / storesTotal).toFixed(1)
                : "—"}
            </div>
            <div className="text-gray-600 text-sm mt-2">users per store</div>
          </div>

          {/* Activation Rate */}
          <div className="bg-white rounded-lg shadow p-6">
            <div className="text-gray-600 text-sm font-medium">Activation</div>
            <div className="text-4xl font-bold text-orange-600 mt-2">
              {storesTotal > 0 && usersTotal > 0
                ? ((storesTotal / usersTotal) * 100).toFixed(1)
                : "0"}
              %
            </div>
            <div className="text-gray-600 text-sm mt-2">stores per user</div>
          </div>
        </div>

        {/* Latest Storefronts Table */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-200">
            <h2 className="text-xl font-bold text-gray-900">Latest Storefronts</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-100 border-b border-gray-200">
                <tr>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">
                    Store Name
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">
                    Subdomain
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">
                    Merchant
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">
                    Products
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">
                    Created
                  </th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900">
                    Link
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {storefronts.length > 0 ? (
                  storefronts.map((store) => (
                    <tr key={store.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 text-sm font-medium text-gray-900">
                        {store.name}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        <code className="bg-gray-100 px-2 py-1 rounded">
                          {store.subdomain}
                        </code>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {store.merchant}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {store.product_count}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">
                        {new Date(store.created_at).toLocaleString()}
                      </td>
                      <td className="px-6 py-4 text-sm">
                        <a
                          href={store.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline"
                        >
                          Visit →
                        </a>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-gray-600">
                      No storefronts yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-8 text-center text-gray-600 text-sm">
          <p>Auto-refreshes every 2 seconds</p>
        </div>
      </div>
    </div>
  );
}
