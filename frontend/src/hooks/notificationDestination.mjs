export const notificationDestination = (relatedEntityType, relatedEntityId) =>
    relatedEntityType?.startsWith('event') && relatedEntityId
        ? `/event-management?eventId=${encodeURIComponent(relatedEntityId)}`
        : relatedEntityType?.startsWith('event') ? '/event-management'
            : relatedEntityType?.startsWith('announcement') && relatedEntityId
                ? `/announcements?announcementId=${encodeURIComponent(relatedEntityId)}`
                : '/notifications'
