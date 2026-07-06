package com.guru.teeth3d.service;

/** Thrown when an upload is rejected or cannot be written/read. */
public class StorageException extends RuntimeException {

	public StorageException(String message) {
		super(message);
	}

	public StorageException(String message, Throwable cause) {
		super(message, cause);
	}
}
