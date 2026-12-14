import { useState } from 'react';

export const useAuthForm = () => {
  const [register, setRegister] = useState(false);
  const [authError, setAuthError] = useState("");
  const [form, setForm] = useState({
    username: "",
    email: "",
    password: ""
  });

  const resetForm = () => {
    setForm({ username: "", email: "", password: "" });
    setAuthError("");
  };

  const handleNewUserClick = () => {
    if (register === false) {
      setRegister(true);
      resetForm();
    }
  };

  const handleBackClick = () => {
    setRegister(false);
    setAuthError("");
    resetForm();
  };

  const handleFormChange = (e) => {
    setAuthError("");
    setForm({
      ...form,
      [e.target.name]: e.target.value
    });
  };

  return {
    register,
    authError,
    setAuthError,
    form,
    resetForm,
    handleNewUserClick,
    handleBackClick,
    handleFormChange,
  };
};
