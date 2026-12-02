import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function useNotifications(enabled) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState('');

  const refresh = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const result = await apiRequest('/api/me/notifications');
      if (!Array.isArray(result.notifications) || !Number.isInteger(result.unreadCount)) {
        throw new Error('Notifications could not be loaded.');
      }
      setNotifications(result.notifications);
      setUnreadCount(result.unreadCount);
      setError('');
    } catch (requestError) {
      setError(requestError.message || 'Notifications could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return undefined;
    }
    refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh({ silent: true });
    }, 4000);
    const onVisible = () => {
      if (!document.hidden) refresh({ silent: true });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, refresh]);

  const markRead = useCallback(async (notificationId) => {
    const previous = notifications;
    const notification = notifications.find((item) => item.id === notificationId);
    if (!notification || notification.read_at) return;
    setNotifications((current) => current.map((item) => (
      item.id === notificationId ? { ...item, read_at: new Date().toISOString() } : item
    )));
    setUnreadCount((count) => Math.max(0, count - 1));
    try {
      const result = await apiRequest(`/api/me/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PATCH' });
      setUnreadCount(result.unreadCount);
      setError('');
    } catch (requestError) {
      setNotifications(previous);
      setUnreadCount((count) => count + 1);
      setError(requestError.message || 'Could not mark the notification as read.');
    }
  }, [notifications]);

  const markAllRead = useCallback(async () => {
    const previous = notifications;
    setNotifications((current) => current.map((item) => ({ ...item, read_at: item.read_at || new Date().toISOString() })));
    setUnreadCount(0);
    try {
      const result = await apiRequest('/api/me/notifications/read-all', { method: 'POST' });
      setUnreadCount(result.unreadCount);
      setError('');
    } catch (requestError) {
      setNotifications(previous);
      setUnreadCount(previous.filter((item) => !item.read_at).length);
      setError(requestError.message || 'Could not mark notifications as read.');
    }
  }, [notifications]);

  return { notifications, unreadCount, loading, error, refresh, markRead, markAllRead };
}
