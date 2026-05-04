export const getEventStatus = (
  startDate: string,
  endDate: string
) => {
  const today = new Date();

  // Normalize time
  today.setHours(0, 0, 0, 0);

  const start = new Date(startDate);
  const end = new Date(endDate);

  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  // Future event
  if (today < start) {
    return "Upcoming";
  }

  // Active event
  if (today >= start && today <= end) {
    return "Active";
  }

  // Past event
  return "Completed";
};