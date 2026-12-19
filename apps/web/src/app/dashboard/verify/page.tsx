"use client";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/lib/toast";
import PageTitle from "@/components/PageTitle";
import dynamic from "next/dynamic";

const VerificationWizard = dynamic(() => import("@/components/VerificationWizard"), { ssr: false });

export default function VerifyPage() {
  const router = useRouter();
  const { user, fetchMe } = useAuthStore();

  const handleComplete = async (data: any) => {
    // Refresh the auth store so the verified badge updates.
    try {
      await fetchMe();
    } catch (err) {
      console.error("Failed to refresh user:", err);
    }

    const verificationStatus = data?.verification_status;

    if (verificationStatus === "Approved") {
      toast.success("Identity verified successfully! ✓");
      setTimeout(() => router.push("/dashboard/settings?tab=identity"), 1500);
    } else if (verificationStatus === "Pending" || verificationStatus === "In Review") {
      toast.success("Documents submitted! We'll email you once your identity is approved.");
      setTimeout(() => router.push("/dashboard/settings?tab=identity"), 1500);
    } else if (verificationStatus === "Declined" || verificationStatus === "Refused") {
      toast.error("Verification failed. Review the feedback and try again.");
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
      <PageTitle title="Verify Identity | Koraa" />
      <VerificationWizard
        onComplete={handleComplete}
        onClose={handleClose}
        fullPage
      />
    </div>
  );
}
