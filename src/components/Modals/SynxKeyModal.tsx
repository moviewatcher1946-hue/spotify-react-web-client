import { useState } from 'react';
import { Input, Modal } from 'antd';
import { clearKey, getKey, setKey } from '../../synx/client';

// Where the player's Synx music key is pasted in. It's saved in this browser only.
export const SynxKeyModal = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [value, setValue] = useState('');
  const hasKey = !!getKey();

  return (
    <Modal
      open={open}
      title='Synx music key'
      okText='Save'
      cancelText='Cancel'
      onOk={() => {
        if (value.trim()) setKey(value);
        setValue('');
        onClose();
      }}
      onCancel={() => {
        setValue('');
        onClose();
      }}
      destroyOnClose
    >
      <p>Paste the key you created in Synx. It's saved in this browser only.</p>
      <Input.Password
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder='sk_...'
        autoComplete='off'
      />
      {hasKey ? (
        <p style={{ marginTop: 12 }}>
          <a
            onClick={() => {
              clearKey();
              onClose();
            }}
          >
            Remove the saved key
          </a>
        </p>
      ) : null}
    </Modal>
  );
};

export default SynxKeyModal;
