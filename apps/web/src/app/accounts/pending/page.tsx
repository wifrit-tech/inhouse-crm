"use client";

import { useEffect, useState } from "react";

interface Payment {
  id: string;
  studentId: string;
  stage: string;
  amount?: number;
  utr?: string;
  proofFileKey?: string;
  attemptNo: number;
  status: string;
}

const usePaymentsData = (): Payment[] => {
  return [
    {
      id: "1",
      studentId: "student-1",
      stage: "REGISTRATION",
      amount: 50000,
      utr: "",
      proofFileKey: "proof-123",
      attemptNo: 1,
      status: "PENDING",
    },
    {
      id: "2",
      studentId: "student-2",
      stage: "REGISTRATION",
      amount: 75000,
      utr: "",
      proofFileKey: "",
      attemptNo: 1,
      status: "PENDING",
    },
    {
      id: "3",
      studentId: "student-3",
      stage: "REGISTRATION",
      amount: 60000,
      utr: "UTR789",
      proofFileKey: "proof-456",
      attemptNo: 1,
      status: "VERIFIED",
    },
  ];
};

export default function AccountsPendingPaymentsPage() {
  const payments = usePaymentsData();

  return (
    <main className="mx-auto max-w-2xl p-8 md:p-12 bg-white">
      <header className="mb-6">
        <h1 className="font-2xl font-semibold">Pending Payments</h1>
        <button
          onClick={() => window.location.href = "/dashboard"}
          className="text-sm text-slate-500 hover:text-slate-700"
        >
          ← Back to Dashboard
        </button>
      </header>

      <div className="space-y-4">
        {payments.map((payment) => (
          <div key={payment.id} className="px-4 py-3 border-b border-slate-200">
            <p>
              Student: {payment.studentId} - Status: {payment.status}
            </p>
            {payment.status === "PENDING" && (
              <>
                <input
                  type="text"
                  placeholder="Enter UTR"
                  className="border rounded px-3 py-2"
                  defaultValue={payment.utr || ""}
                />
                <button
                  onClick={() => alert("Payment verified")}
                  className="rounded bg-teal-600 px-3 py-2 text-white text-sm ml-2 hover:bg-teal-800"
                >
                  Verify
                </button>
                <button
                  onClick={() => alert("Payment rejected")}
                  className="rounded bg-red-500 px-3 py-2 text-white text-sm ml-2 hover:bg-red-700"
                >
                  Reject
                </button>
              </>
            )}
            {payment.status === "VERIFIED" && (
              <p className="text-sm text-green-600">Verified</p>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}