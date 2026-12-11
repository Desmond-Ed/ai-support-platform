import { CustomerChat } from '../components/CustomerChat';
import { useAuth } from '../context/AuthContext';

export function CustomerChatPage() {
  const { token } = useAuth();
  return <CustomerChat token={token} />;
}
