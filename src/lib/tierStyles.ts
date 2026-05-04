// utils/tierStyles.ts

export const getTierConfig = (tier?: string) => {
  if (!tier) {
    return {
      label: "—",
      className: "border-gray-300 bg-gray-100 text-gray-700",
    };
  }

  const value = tier.toLowerCase();

  if (value.includes("gold")) {
    return {
      label: "Gold",
      className: "border-yellow-500 bg-yellow-100 text-yellow-700",
    };
  }

  if (value.includes("platinum")) {
    return {
      label: "Platinum",
      className: "border-slate-400 bg-slate-100 text-slate-700",
    };
  }

  if (value.includes("silver")) {
    return {
      label: "Silver",
      className: "border-gray-400 bg-gray-100 text-gray-700",
    };
  }

  if (value.includes("bronze")) {
    return {
      label: "Bronze",
      className: "border-amber-700 bg-amber-100 text-amber-800",
    };
  }

  return {
    label: tier,
    className: "border-gray-300 bg-gray-100 text-gray-700",
  };
};