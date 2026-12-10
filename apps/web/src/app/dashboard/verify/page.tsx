"use client";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/auth";
import { merchantApi } from "@/lib/api";
import { toast } from "@/lib/toast";
import dynamic from "next/dynamic";

const VerificationWizard = dynamic(() => import("@/components/VerificationWizard"), { ssr: false });

export default function VerifyPage() {
  const router = useRouter();
  const { user, fetchMe } = useAuthStore();

  const handleComplete = async (data: any) => {
    // Refresh identity status
    try {
      const updated = await merchantApi.getIdentity();
      await fetchMe();

      if (data.status === "Approved") {
        toast.success("Identity verified successfully! ✓");
        setTimeout(() => router.push("/dashboard/settings?tab=identity"), 1500);
      } else if (data.status === "In Review") {
        toast("Your documents are under review. We'll notify you shortly.", { icon: "🔎" });
        setTimeout(() => router.push("/dashboard/settings?tab=identity"), 1500);
      } else if (data.status === "Declined") {
        toast.error(data.message || "Verification failed. Please try again.");
      }
    } catch (err) {
      console.error("Failed to refresh identity:", err);
      toast.error("Failed to complete verification");
    }
  };

  const handleClose = () => {
    router.back();
  };

  return (
    <div style={{
      minHeight: "100vh",
      background: "var(--surface-950)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: 16,
    }}>
      <VerificationWizard
        onComplete={handleComplete}
        onClose={handleClose}
        fullPage
      />
    </div>
  );
}
