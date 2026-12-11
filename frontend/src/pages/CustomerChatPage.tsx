import { CustomerChat } from '../components/CustomerChat';
import { useAuth } from '../context/AuthContext';

export function CustomerChatPage() {
  const { token } = useAuth();

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">
      <CustomerChat token={token} />
    </div>
  );
}
